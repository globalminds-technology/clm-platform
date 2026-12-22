# Deploying the CLM Hub on AWS EC2

This guide sets up the hub on one small AWS server. Substations connect to the hub, and the backend tells each substation where the hub is.

**How the parts connect:** Substations → Hub (EC2, port 8443) → Neon database ← Backend (Render)

| Item | Value used |
|---|---|
| AWS region | Asia Pacific (Singapore), `ap-southeast-1`, the same region as Neon and Render |
| Server | Amazon Linux 2023, `t3.micro`, 8 GB disk |
| Fixed public IP (Elastic IP) | `18.138.106.202` |
| Hub address | `https://18.138.106.202:8443` |
| SSH key file | `D:\keys\clm-hub.pem` (kept outside the project, never committed) |

---

## Before you start (on your PC)

The hub program is already built as one file: `out\release\clm-hub-linux-amd64`.

To rebuild it after code changes, run this in Git Bash from the project folder:

```bash
bash infra/hub/build-release.sh
```

You need three files:
- `out\release\clm-hub-linux-amd64`: the hub program
- `infra\hub\setup-hub.sh`: the install script
- `infra\hub\clm-hub.service`: keeps the hub running and restarts it after a crash or reboot

---

## Step 1: Create the EC2 server

1. In the AWS Console, check that the region at the top right is **Asia Pacific (Singapore)**.
2. Go to **EC2 → Instances → Launch instances**.
3. **Name:** `clm-hub`
4. **OS image:** Amazon Linux 2023
5. **Instance type:** `t3.micro`
6. **Key pair:** Create new key pair.
   - Name: `clm-hub`, type RSA, format `.pem`.
   - The file downloads once. Move it to `D:\keys\clm-hub.pem`.
7. **Network settings → Edit:**
   - Leave VPC, Subnet and Auto-assign public IP (Enable) at their defaults.
   - Firewall: **Create security group**, name `clm-hub-sg`, description `CLM hub`.
   - Set the inbound rules:

     | Rule | Type | Port | Source | Who uses it |
     |---|---|---|---|---|
     | 1 | SSH | 22 | Anywhere | Only you, to log in and manage the server. Login also needs the `.pem` key. |
     | 2 | Custom TCP | 8443 | Anywhere | Substations from any client network. Only substations with a hub-issued certificate are accepted. |

8. **Storage:** keep the default, 8 GB.
9. Click **Launch instance**. Wait until the state is **Running** and the status checks show **3/3 checks passed**.

## Step 2: Give the server a fixed IP (Elastic IP)

Without this, the public IP changes every time the server is stopped and started.

1. Go to **EC2 → Network & Security → Elastic IPs → Allocate Elastic IP address**.
2. Keep the defaults (Amazon's pool, `ap-southeast-1`) and click **Allocate**.
3. Click **Associate this Elastic IP address**.
4. Set **Resource type** to Instance and **Instance** to `clm-hub`, then click **Associate**.

Result: the fixed IP is `18.138.106.202`.

## Step 3: Protect the key file (PowerShell on your PC)

SSH refuses to use a key file that other Windows users can read. Run:

```powershell
icacls D:\keys\clm-hub.pem /inheritance:r /remove "Authenticated Users" "Users" "Everyone" "BUILTIN\Administrators" "SYSTEM"; icacls D:\keys\clm-hub.pem /grant:r "$($env:USERNAME):R"
```

To check, run `icacls D:\keys\clm-hub.pem`. It should list only your user name, with `(R)`.

## Step 4: Copy the hub files to the server (PowerShell on your PC)

From `D:\personal\clm-platform`:

```powershell
scp -i D:\keys\clm-hub.pem out\release\clm-hub-linux-amd64 infra\hub\setup-hub.sh infra\hub\clm-hub.service ec2-user@18.138.106.202:~/
```

The first time, it asks "Are you sure you want to continue connecting?". Type `yes`.

All three files should show `100%`.

## Step 5: Log in to the server

```powershell
ssh -i D:\keys\clm-hub.pem ec2-user@18.138.106.202
```

The prompt changes to `[ec2-user@ip-... ~]$`. You are now on the server.

## Step 6: Install and start the hub (on the server)

```bash
sudo bash setup-hub.sh --host 18.138.106.202 --binary ./clm-hub-linux-amd64
```

When it asks for **DATABASE_URL**:
- Paste the `DATABASE_URL` value from `apps/backend/.env` (the same value Render uses).
- Paste it with a right-click. The input stays hidden, which is expected. Press Enter.

The script does the following:
- installs the hub to `/usr/local/bin/clm-hub`;
- creates the hub's certificates in `/etc/clm-hub/pki`;
- saves the settings in `/etc/clm-hub/hub.env`, readable only by root and the hub;
- starts the hub as a service that restarts automatically after a crash or reboot;
- prints the two values the backend needs: `HUB_PUBLIC_URL` and `HUB_CA_CERT_PEM`.

Expected output: `Active: active (running)`.

## Step 7: Check the hub is reachable (PowerShell on your PC)

```powershell
curl.exe -k https://18.138.106.202:8443/healthz
```

Expected answer: `{"status":"ok"}`

## Step 8: Connect the backend to the hub (Render)

1. Go to **Render → backend service → Environment → Add Environment Variable**.
2. Add these two variables:

   | Key | Value |
   |---|---|
   | `HUB_PUBLIC_URL` | `https://18.138.106.202:8443` |
   | `HUB_CA_CERT_PEM` | The whole certificate block printed in Step 6, from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`. Multiple lines are fine. |

3. Click **Save Changes**. Render redeploys the backend.

To print the certificate again later, run this on the server:

```bash
sudo cat /etc/clm-hub/pki/ca.crt
```

---

## Updating the hub later

1. On your PC, rebuild with `bash infra/hub/build-release.sh`.
2. Copy only the program:

   ```powershell
   scp -i D:\keys\clm-hub.pem out\release\clm-hub-linux-amd64 ec2-user@18.138.106.202:~/
   ```

3. On the server, replace the program and restart:

   ```bash
   sudo install -m 0755 ./clm-hub-linux-amd64 /usr/local/bin/clm-hub && sudo systemctl restart clm-hub
   ```

The certificates and settings stay the same, so nothing changes in Render.

## Useful commands on the server

| Task | Command |
|---|---|
| Is the hub running? | `sudo systemctl status clm-hub` |
| Last 30 log lines | `sudo journalctl -u clm-hub -n 30 --no-pager` |
| Follow the logs live | `sudo journalctl -u clm-hub -f` |
| Restart | `sudo systemctl restart clm-hub` |
| Stop | `sudo systemctl stop clm-hub` |

## Common problems

| Problem | Fix |
|---|---|
| `Bad permissions ... UNPROTECTED PRIVATE KEY FILE` | Run Step 3 again. |
| `scp` or `ssh` hangs or times out | Check that the Elastic IP is associated with `clm-hub` and the SSH rule (port 22) exists. |
| `Sudo is disabled on this machine` | The command was run on your Windows PC. Run it in the window logged in to the server (`[ec2-user@...]$`). |
| `healthz` does not answer | Check that the port 8443 rule exists, then check `systemctl status clm-hub` and the logs. |

## Cost

| Item | Cost |
|---|---|
| `t3.micro` | Free for the first 12 months on a new AWS account, then about US$8–9 a month |
| Elastic IP | About US$3.6 a month while attached |

## Later, for production

- Close port 22 and manage the server through AWS Systems Manager (Session Manager) instead of SSH.
- Replace the development certificates with production ones.
- Optional: deploy hub updates automatically from GitHub.
