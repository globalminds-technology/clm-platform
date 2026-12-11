package executor

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/sha1"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/clm-platform/protocol"
	pkcs12 "software.sslmate.com/src/go-pkcs12"
)

// Windows targets: IIS, the Windows certificate store and SQL Server.
//
// The certificate and key are imported into LocalMachine\<store> as a PFX with a
// random one-time password; the key is imported NON-exportable. All PowerShell
// scripts below are fixed text: values from the job reach them only as environment
// variables (validated first), so a job can never inject commands.

var (
	storeRe    = regexp.MustCompile(`^(My|WebHosting|CA|Root|TrustedPeople)$`)
	siteRe     = regexp.MustCompile(`^[A-Za-z0-9 ._()-]{1,128}$`)
	hostRe     = regexp.MustCompile(`^(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*$`)
	instanceRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_$]{0,15}$`)
	thumbRe    = regexp.MustCompile(`^[0-9A-Fa-f]{40}$`)
)

func thumbprint(c *x509.Certificate) string {
	s := sha1.Sum(c.Raw) // Windows identifies certificates by SHA-1 thumbprint
	return strings.ToUpper(hex.EncodeToString(s[:]))
}

func (e *Executor) installWindows(ctx context.Context, profileName string, p protocol.InstallCertPayload, leaf *x509.Certificate, chain []*x509.Certificate, key crypto.Signer, fingerprint string, log Logger) (any, error) {
	if runtime.GOOS != "windows" {
		return nil, fmt.Errorf("profile %s needs a Windows substation", profileName)
	}
	store := p.StoreName
	if store == "" {
		store = "My"
	}
	if !storeRe.MatchString(store) {
		return nil, fmt.Errorf("storeName %q is not allowed", store)
	}
	thumb := thumbprint(leaf)
	res := protocol.InstallCertResult{FingerprintSHA256: fingerprint, Thumbprint: thumb}

	// Validate target fields before touching the store.
	var site, host, ip string
	port := 443
	switch profileName {
	case "IIS":
		site, host, ip = p.Site, p.HostHeader, p.BindingIP
		if site == "" {
			site = "Default Web Site"
		}
		if !siteRe.MatchString(site) {
			return nil, fmt.Errorf("IIS site name %q is invalid", site)
		}
		if host != "" && !hostRe.MatchString(host) {
			return nil, fmt.Errorf("hostHeader %q is invalid", host)
		}
		if ip == "" {
			ip = "*"
		} else if ip != "*" && net.ParseIP(ip) == nil {
			return nil, fmt.Errorf("bindingIp %q is invalid", ip)
		}
		if p.BindingPort != 0 {
			port = p.BindingPort
		}
		if port < 1 || port > 65535 {
			return nil, errors.New("bindingPort is invalid")
		}
	case "MSSQL":
		if p.SQLInstance == "" {
			p.SQLInstance = "MSSQLSERVER"
		}
		if !instanceRe.MatchString(p.SQLInstance) {
			return nil, fmt.Errorf("sqlInstance %q is invalid", p.SQLInstance)
		}
		if store != "My" {
			return nil, errors.New("SQL Server reads certificates from the My store only")
		}
	}

	if err := e.importToStore(ctx, store, leaf, chain, key); err != nil {
		return nil, err
	}
	log("INFO", fmt.Sprintf("imported %s into LocalMachine\\%s (thumbprint %s, key not exportable)", leaf.Subject.CommonName, store, thumb))

	switch profileName {
	case "WINDOWS_STORE":
		return res, nil

	case "IIS":
		env := map[string]string{"CLM_SITE": site, "CLM_HOST": host, "CLM_IP": ip, "CLM_PORT": fmt.Sprint(port), "CLM_STORE": store, "CLM_THUMBPRINT": thumb}
		out, err := runPowerShell(ctx, iisBindScript, env)
		if err != nil {
			return nil, fmt.Errorf("IIS binding update failed (nothing changed): %v %s", err, out)
		}
		prev, prevStore, created := kv(out, "PREVIOUS"), kv(out, "PREVIOUS_STORE"), kv(out, "CREATED") == "True"
		res.PreviousThumbprint = prev
		res.Reloaded = true
		log("INFO", fmt.Sprintf("IIS binding %s:%d:%s on %q now uses %s (was %s)", ip, port, host, site, thumb, orNone(prev)))

		rollback := func(cause error) (any, error) {
			log("ERROR", "IIS install failed, rolling back: "+cause.Error())
			renv := map[string]string{"CLM_SITE": site, "CLM_HOST": host, "CLM_IP": ip, "CLM_PORT": fmt.Sprint(port), "CLM_STORE": prevStore, "CLM_PREVIOUS": prev}
			if created || prev == "" {
				renv["CLM_PREVIOUS"] = ""
			}
			if prevStore == "" {
				renv["CLM_STORE"] = "My"
			}
			if out, err := runPowerShell(ctx, iisRollbackScript, renv); err != nil {
				log("ERROR", "IIS rollback failed: "+err.Error()+" "+out)
			} else if renv["CLM_PREVIOUS"] != "" {
				log("INFO", "IIS binding restored to the previous certificate "+prev)
			} else {
				log("INFO", "new IIS binding removed")
			}
			res.RolledBack = true
			return res, cause
		}

		vhost := p.VerifyHost
		if vhost == "" {
			vhost = "127.0.0.1"
			if ip != "*" {
				vhost = ip
			}
		}
		sni := host
		if strings.HasPrefix(sni, "*.") {
			sni = "check" + sni[1:]
		}
		if err := verifyServed(ctx, vhost, port, sni, fingerprint); err != nil {
			return rollback(err)
		}
		res.Verified = true
		log("INFO", fmt.Sprintf("verified: %s:%d serves the new certificate", vhost, port))
		return res, nil

	case "MSSQL":
		env := map[string]string{"CLM_SQL_INSTANCE": p.SQLInstance, "CLM_THUMBPRINT": thumb, "CLM_MODE": "apply"}
		out, err := runPowerShell(ctx, mssqlScript, env)
		prev := kv(out, "PREVIOUS")
		res.PreviousThumbprint = strings.ToUpper(prev)
		if err != nil {
			log("ERROR", "SQL Server did not come back with the new certificate, rolling back: "+err.Error()+" "+out)
			renv := map[string]string{"CLM_SQL_INSTANCE": p.SQLInstance, "CLM_PREVIOUS": prev, "CLM_MODE": "rollback"}
			if prev != "" && !thumbRe.MatchString(prev) {
				renv["CLM_PREVIOUS"] = ""
			}
			if rout, rerr := runPowerShell(ctx, mssqlScript, renv); rerr != nil {
				log("ERROR", "SQL Server rollback failed: "+rerr.Error()+" "+rout)
			} else {
				log("INFO", "SQL Server restored to the previous certificate and restarted")
			}
			res.RolledBack = true
			return res, fmt.Errorf("SQL Server certificate change failed: %v", err)
		}
		res.Reloaded, res.Verified = true, true
		log("INFO", fmt.Sprintf("SQL Server %s now uses %s and is running", p.SQLInstance, thumb))
		return res, nil
	}
	return nil, fmt.Errorf("unknown Windows profile %s", profileName)
}

// importToStore imports leaf+key (non-exportable) into LocalMachine\store and the
// intermediates into LocalMachine\CA, so IIS can send the full chain.
func (e *Executor) importToStore(ctx context.Context, store string, leaf *x509.Certificate, chain []*x509.Certificate, key crypto.Signer) error {
	pw := make([]byte, 24)
	if _, err := rand.Read(pw); err != nil {
		return err
	}
	password := base64.RawURLEncoding.EncodeToString(pw)
	// 3DES PFX: the format every supported Windows version can import.
	pfx, err := pkcs12.LegacyDES.Encode(key, leaf, nil, password)
	if err != nil {
		return fmt.Errorf("build PFX: %w", err)
	}
	dir, err := os.MkdirTemp(e.Cfg.StateDir, "import-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	pfxFile := filepath.Join(dir, "cert.pfx")
	if err := os.WriteFile(pfxFile, pfx, 0o600); err != nil {
		return err
	}
	var chainFiles []string
	for i, c := range chain {
		if bytes.Equal(c.RawIssuer, c.RawSubject) {
			continue // roots are never installed by the substation
		}
		f := filepath.Join(dir, fmt.Sprintf("chain%d.cer", i))
		if err := os.WriteFile(f, c.Raw, 0o600); err != nil {
			return err
		}
		chainFiles = append(chainFiles, f)
	}
	out, err := runPowerShell(ctx, importScript, map[string]string{
		"CLM_PFX_FILE": pfxFile, "CLM_PFX_PASSWORD": password, "CLM_STORE": store, "CLM_CHAIN_FILES": strings.Join(chainFiles, ";"),
	})
	if err != nil {
		return fmt.Errorf("certificate import failed: %v %s", err, out)
	}
	return nil
}

func kv(out, k string) string {
	for _, l := range strings.Split(out, "\n") {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, k+"=") {
			return strings.TrimPrefix(l, k+"=")
		}
	}
	return ""
}

func orNone(s string) string {
	if s == "" {
		return "none"
	}
	return s
}

// runPowerShell runs a fixed script with -EncodedCommand; values go in env vars.
func runPowerShell(ctx context.Context, script string, env map[string]string) (string, error) {
	if runtime.GOOS != "windows" {
		return "", errors.New("PowerShell targets need a Windows substation")
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	u := utf16.Encode([]rune("$ErrorActionPreference = 'Stop'\n" + script))
	b := make([]byte, len(u)*2)
	for i, r := range u {
		binary.LittleEndian.PutUint16(b[i*2:], r)
	}
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", base64.StdEncoding.EncodeToString(b))
	cmd.Env = os.Environ()
	for k, v := range env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	var out bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()
	s := strings.TrimSpace(out.String())
	if len(s) > 2000 {
		s = s[:2000]
	}
	return s, err
}

const importScript = `
$pw = ConvertTo-SecureString -String $env:CLM_PFX_PASSWORD -AsPlainText -Force
$null = Import-PfxCertificate -FilePath $env:CLM_PFX_FILE -CertStoreLocation ("Cert:\LocalMachine\" + $env:CLM_STORE) -Password $pw
foreach ($f in ($env:CLM_CHAIN_FILES -split ';')) {
  if ($f) { $null = Import-Certificate -FilePath $f -CertStoreLocation 'Cert:\LocalMachine\CA' }
}
Write-Output 'IMPORTED'
`

const iisBindScript = `
Import-Module WebAdministration
$site = $env:CLM_SITE; $info = $env:CLM_IP + ':' + $env:CLM_PORT + ':' + $env:CLM_HOST
if (-not (Get-Website -Name $site)) { throw ("IIS site '" + $site + "' was not found") }
$b = Get-WebBinding -Name $site -Protocol https | Where-Object { $_.bindingInformation -eq $info }
$created = $false
if (-not $b) {
  $flags = 0; if ($env:CLM_HOST) { $flags = 1 }
  New-WebBinding -Name $site -Protocol https -IPAddress $env:CLM_IP -Port ([int]$env:CLM_PORT) -HostHeader $env:CLM_HOST -SslFlags $flags
  $b = Get-WebBinding -Name $site -Protocol https | Where-Object { $_.bindingInformation -eq $info }
  $created = $true
}
$prev = [string]$b.certificateHash
$prevStore = [string]$b.certificateStoreName
$b.AddSslCertificate($env:CLM_THUMBPRINT, $env:CLM_STORE)
Write-Output ('PREVIOUS=' + $prev)
Write-Output ('PREVIOUS_STORE=' + $prevStore)
Write-Output ('CREATED=' + $created)
`

const iisRollbackScript = `
Import-Module WebAdministration
$site = $env:CLM_SITE; $info = $env:CLM_IP + ':' + $env:CLM_PORT + ':' + $env:CLM_HOST
$b = Get-WebBinding -Name $site -Protocol https | Where-Object { $_.bindingInformation -eq $info }
if (-not $b) { return }
if ($env:CLM_PREVIOUS) {
  $b.AddSslCertificate($env:CLM_PREVIOUS, $env:CLM_STORE)
} else {
  $b.RemoveSslCertificate()
  Remove-WebBinding -Name $site -Protocol https -BindingInformation $info
}
`

const mssqlScript = `
$inst = $env:CLM_SQL_INSTANCE
$id = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL').$inst
if (-not $id) { throw ("SQL Server instance '" + $inst + "' was not found") }
$key = 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\' + $id + '\MSSQLServer\SuperSocketNetLib'
$old = [string](Get-ItemProperty -Path $key).Certificate
Write-Output ('PREVIOUS=' + $old)
$svc = 'MSSQLSERVER'; if ($inst -ne 'MSSQLSERVER') { $svc = 'MSSQL$' + $inst }
if ($env:CLM_MODE -eq 'apply') {
  $acct = (Get-CimInstance Win32_Service -Filter ("Name='" + $svc + "'")).StartName
  $cert = Get-Item ('Cert:\LocalMachine\My\' + $env:CLM_THUMBPRINT)
  $k = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
  if (-not $k) { $k = [System.Security.Cryptography.X509Certificates.ECDsaCertificateExtensions]::GetECDsaPrivateKey($cert) }
  if ($k.Key) { $name = $k.Key.UniqueName } else { $name = $k.CspKeyContainerInfo.UniqueKeyContainerName }
  $file = @(($env:ProgramData + '\Microsoft\Crypto\Keys\' + $name), ($env:ProgramData + '\Microsoft\Crypto\RSA\MachineKeys\' + $name)) | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $file) { throw 'private key file of the certificate was not found' }
  & icacls.exe $file /grant ($acct + ':R') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw ('could not give ' + $acct + ' read access to the private key') }
  Set-ItemProperty -Path $key -Name Certificate -Value $env:CLM_THUMBPRINT.ToLower()
} else {
  Set-ItemProperty -Path $key -Name Certificate -Value $env:CLM_PREVIOUS
}
Restart-Service -Name $svc -Force
(Get-Service -Name $svc).WaitForStatus('Running', [TimeSpan]::FromSeconds(90))
Write-Output 'RUNNING'
`
