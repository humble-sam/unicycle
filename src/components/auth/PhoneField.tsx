import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/** Same rule as the server (core/phone.js): optional +91 or leading 0, then 10 digits starting 6–9. */
export function isValidIndianMobile(raw: string): boolean {
  let d = raw.replace(/[\s().-]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d);
}

/** Mandatory, private mobile number with a fixed +91 prefix. */
export function PhoneField({ id = "phone", value, onChange, invalid, hint }: {
  id?: string; value: string; onChange: (v: string) => void; invalid?: boolean; hint?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t("phone.label")}</Label>
      <div className={cn("flex h-12 min-w-0 items-center overflow-hidden rounded-xl border bg-background", invalid ? "border-destructive" : "border-input")}>
        <span className="flex h-full shrink-0 items-center border-r bg-muted px-3 text-sm text-muted-foreground" aria-hidden="true">{t("phone.prefix")}</span>
        <Input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={16}
          placeholder={t("phone.placeholder")}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d\s+-]/g, ""))}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-help`}
          className="h-full min-w-0 flex-1 rounded-none border-0 text-base shadow-none focus-visible:ring-0 sm:text-sm"
        />
      </div>
      <p id={`${id}-help`} className={cn("text-xs", invalid ? "text-destructive" : "text-muted-foreground")}>
        {invalid ? t("phone.invalid") : hint || t("phone.help")}
      </p>
    </div>
  );
}
