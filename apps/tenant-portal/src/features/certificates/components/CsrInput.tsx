import React, { useId } from 'react';
import { Copy } from 'lucide-react';
import { toast } from '@clm/ui';

interface Props {
  /** Every DNS name of the certificate, the common name first. */
  names: string[];
  value: string;
  onChange: (csrPem: string) => void;
}

/** The command that makes a key and CSR on the owner's server, and a box to paste the CSR. */
export const CsrInput: React.FC<Props> = ({ names, value, onChange }) => {
  const id = useId();
  const cn = names[0];
  if (!cn) return <p className="text-[11px] text-slate-500">Type the common name first. Then CertFlow shows the command to run on your server.</p>;
  // A new file name, so the key now in use is not overwritten.
  const fileName = `${cn.replace('*', 'wildcard')}-new`;
  const command = `openssl req -new -newkey rsa:2048 -nodes -keyout "${fileName}.key" -out "${fileName}.csr" -subj "/CN=${cn}" -addext "subjectAltName=${names.map((n) => `DNS:${n}`).join(',')}"`;
  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-bold text-slate-700">1. Run this on your server</span>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(command).then(() => toast.success('Copied', 'Run it on your server.'), () => toast.error('Could not copy', 'Select the text and copy it.'))}
            className="flex items-center gap-1 text-[11px] font-bold text-blue-700 cursor-pointer"
          >
            <Copy className="h-3 w-3" /> Copy
          </button>
        </div>
        <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono whitespace-pre-wrap break-all" data-testid="csr-command">{command}</pre>
        <p className="text-[11px] text-slate-500 mt-1">It makes two files. Keep {fileName}.key on the server and never share it.</p>
      </div>
      <div>
        <label htmlFor={id} className="block text-xs font-bold text-slate-700 mb-1.5">2. Paste the text of {fileName}.csr</label>
        <textarea
          id={id}
          data-testid="csr-pem"
          rows={6}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="-----BEGIN CERTIFICATE REQUEST-----"
          spellCheck={false}
          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-[11px] font-mono focus:outline-none focus:border-blue-600 bg-white"
        />
      </div>
    </div>
  );
};
