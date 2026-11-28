function toMinorUnits(value: string | number): bigint | null {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  try {
    return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  } catch {
    return null;
  }
}

export function priceToMinorUnits(value: string | number) {
  return toMinorUnits(value);
}

export function formatVnd(value: string | number) {
  const minorUnits = toMinorUnits(value);
  return minorUnits === null ? "—" : formatVndMinorUnits(minorUnits);
}

export function formatVndMinorUnits(minorUnits: bigint) {
  const whole = minorUnits / BigInt(100);
  const fraction = minorUnits % BigInt(100);
  const formattedWhole = new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 0,
  }).format(whole);
  const formattedFraction = fraction === BigInt(0)
    ? ""
    : `,${fraction.toString().padStart(2, "0").replace(/0$/, "")}`;

  return `${formattedWhole}${formattedFraction} ₫`;
}
