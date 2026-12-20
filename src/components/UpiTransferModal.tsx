import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, ShieldCheck, Smartphone } from 'lucide-react';
import { formatMoney } from '../lib/format';
import type { UpiTransferInstruction } from '../types';
import { Button, Input, Modal } from './ui';

export function buildUpiUri(upiId: string, name: string, amountCents: number, note: string, currency = 'INR'): string {
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: name.trim() || 'Pocketbook Transfer',
    am: (amountCents / 100).toFixed(2),
    cu: currency === 'INR' ? 'INR' : 'INR',
    tn: note.trim().slice(0, 60) || 'Pocketbook transfer',
  });
  return `upi://pay?${params.toString()}`;
}

export function UpiTransferModal({
  open,
  onClose,
  instruction,
  currency = 'INR',
}: {
  open: boolean;
  onClose: () => void;
  instruction: UpiTransferInstruction | null;
  currency?: string;
}) {
  const [upiId, setUpiId] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedField, setCopiedField] = useState<'upi' | 'amt' | null>(null);

  useEffect(() => {
    if (open && instruction) {
      setUpiId(instruction.upiId || '');
      setCopiedField(null);
    }
  }, [open, instruction]);

  const validUpi = upiId.trim().includes('@') && upiId.trim().length >= 5;
  const amountStr = instruction ? (instruction.amountCents / 100).toFixed(2) : '0.00';
  const uri = instruction && validUpi ? buildUpiUri(upiId, instruction.toAccountName, instruction.amountCents, instruction.note, currency) : '';

  useEffect(() => {
    if (!uri) {
      setQrDataUrl('');
      return;
    }
    let alive = true;
    QRCode.toDataURL(uri, {
      width: 220,
      margin: 2,
      color: { dark: '#18181b', light: '#ffffff' },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl('');
      });
    return () => {
      alive = false;
    };
  }, [uri]);

  async function copy(text: string, field: 'upi' | 'amt') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <Modal
      open={open && Boolean(instruction)}
      onClose={onClose}
      title={instruction?.label || 'Move Money via PhonePe / UPI'}
      subtitle={
        instruction
          ? `Transfer ${formatMoney(instruction.amountCents, currency)} to ${instruction.toAccountName}`
          : undefined
      }
      maxWidth="max-w-md"
    >
      {instruction && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/20 flex items-center justify-between">
            <div>
              <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--accent)]">Exact Amount</p>
              <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-0.5">
                {formatMoney(instruction.amountCents, currency)}
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => void copy(amountStr, 'amt')}>
              {copiedField === 'amt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedField === 'amt' ? 'Copied' : 'Copy'}
            </Button>
          </div>

          <Input
            label="Recipient UPI ID (save in Accounts to pre-fill)"
            placeholder="e.g. yourname@ybl or 9876543210@ibl"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
          />

          {validUpi ? (
            <div className="space-y-3">
              {qrDataUrl && (
                <div className="flex flex-col items-center p-4 rounded-xl bg-white border border-[var(--border)]">
                  <img src={qrDataUrl} alt="Scan with PhonePe or any UPI app" className="w-48 h-48 rounded-lg" />
                  <p className="text-[0.72rem] text-[#52525b] mt-2 text-center">
                    Scan with <strong>PhonePe, GPay, or Paytm</strong> on your phone to send instantly
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={uri}
                  className="btn-animated btn-shimmer inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#5f259f] text-white text-xs font-semibold hover:opacity-95"
                >
                  <Smartphone className="w-3.5 h-3.5" /> Open PhonePe / UPI
                  <ExternalLink className="w-3 h-3" />
                </a>
                <Button variant="secondary" onClick={() => void copy(upiId.trim(), 'upi')}>
                  {copiedField === 'upi' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'upi' ? 'UPI Copied' : 'Copy UPI ID'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--ink-muted)] leading-relaxed">
              Enter your PhonePe / bank UPI ID above to generate an instant QR code and 1-tap payment link. You can save it permanently under <strong>Accounts &amp; Cash → Edit</strong>.
            </div>
          )}

          <div className="flex items-start gap-2 p-3 rounded-xl bg-[var(--income-soft)] text-[var(--income)] text-[0.72rem] leading-relaxed">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>100% RBI-safe:</strong> Pocketbook never asks for or stores your UPI PIN or bank password. You approve the actual transfer inside PhonePe / your UPI app.
            </span>
          </div>

          <div className="flex justify-end pt-1">
            <Button variant="ghost" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
