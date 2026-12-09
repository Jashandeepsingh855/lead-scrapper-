import type { ScrapedLead } from "./types";

/**
 * Replaces dynamic template variables such as:
 * {{business_name}}, {{city}}, {{demo_link}}, {{upi_id}}, {{quote_total}},
 * {business_name}, {cafe_name}, {location}, {phone}
 */
export function renderPitchMessage(
  template: string,
  businessTitle: string,
  location?: string,
  lead?: Partial<ScrapedLead>,
  demoLink?: string,
  paymentFields?: { upiId?: string; quoteTotal?: number }
): string {
  const safeTitle = businessTitle.trim();
  const safeCity = (location || "your area").trim();
  const safeDemo = demoLink?.trim();
  const safeUpi = paymentFields?.upiId?.trim();
  const safeQuote =
    typeof paymentFields?.quoteTotal === "number" && paymentFields.quoteTotal > 0
      ? `₹${paymentFields.quoteTotal.toLocaleString("en-IN")}`
      : "";

  let rendered = template
    .replace(/\{\{business_name\}\}/gi, safeTitle)
    .replace(/\{cafe_name\}/gi, safeTitle)
    .replace(/\{business_name\}/gi, safeTitle)
    .replace(/\{\{city\}\}/gi, safeCity)
    .replace(/\{city\}/gi, safeCity)
    .replace(/\{location\}/gi, safeCity);

  if (safeDemo) {
    rendered = rendered
      .replace(/\{\{demo_link\}\}/gi, ` (${safeDemo})`)
      .replace(/\{demo_link\}/gi, ` (${safeDemo})`);
  } else {
    rendered = rendered
      .replace(/\s*\{\{demo_link\}\}/gi, "")
      .replace(/\s*\{demo_link\}/gi, "");
  }

  if (safeUpi) {
    rendered = rendered
      .replace(/\{\{upi_id\}\}/gi, safeUpi)
      .replace(/\{upi_id\}/gi, safeUpi);
  } else {
    rendered = rendered
      .replace(/\s*\{\{upi_id\}\}/gi, "")
      .replace(/\s*\{upi_id\}/gi, "");
  }

  if (safeQuote) {
    rendered = rendered
      .replace(/\{\{quote_total\}\}/gi, safeQuote)
      .replace(/\{quote_total\}/gi, safeQuote);
  } else {
    rendered = rendered
      .replace(/\s*\{\{quote_total\}\}/gi, "")
      .replace(/\s*\{quote_total\}/gi, "");
  }

  if (lead?.phone) {
    rendered = rendered
      .replace(/\{\{phone\}\}/gi, lead.phone.trim())
      .replace(/\{phone\}/gi, lead.phone.trim());
  }

  if (lead?.rating) {
    rendered = rendered.replace(/\{rating\}/gi, lead.rating.toFixed(1));
  }

  return rendered.trim();
}

/**
 * Builds a clean tel: URL by stripping spaces/dashes/parens so macOS FaceTime,
 * iPhone Continuity, and mobile dialers launch immediately.
 */
export function buildTelUrl(phone: string, whatsappPhone?: string): string {
  const source = (phone || whatsappPhone || "").trim();
  const hasPlus = source.startsWith("+");
  const digits = (hasPlus ? source : whatsappPhone || source).replace(/\D/g, "");
  if (!digits) return "tel:";
  return `tel:${hasPlus || digits.length > 10 ? `+${digits}` : digits}`;
}

function normalizeWhatsAppDigits(phone: string): string {
  return inspectIndianPhone(phone).waDigits || phone.replace(/\D/g, "");
}

/**
 * Builds the universal WhatsApp deep link (works on iPhone, Android, Mac, and Desktop):
 * https://wa.me/{phone}?text={encodedMessage}
 */
export function buildWhatsAppDesktopUrl(
  whatsappPhone: string,
  message: string
): string {
  return buildWhatsAppUniversalUrl(whatsappPhone, message);
}

/**
 * Builds WhatsApp Web link on desktop or universal wa.me on mobile:
 */
export function buildWhatsAppWebUrl(
  whatsappPhone: string,
  message: string
): string {
  const isMobile =
    typeof navigator !== "undefined" &&
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "");
  if (isMobile) {
    return buildWhatsAppUniversalUrl(whatsappPhone, message);
  }
  const cleanPhone = normalizeWhatsAppDigits(whatsappPhone);
  const encodedMessage = encodeURIComponent(message);
  return cleanPhone
    ? `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMessage}`
    : `https://wa.me/?text=${encodedMessage}`;
}

/**
 * Builds universal wa.me deep link (works seamlessly on mobile Android & iOS browsers):
 * https://wa.me/{phone}?text={encodedMessage}
 */
export function buildWhatsAppUniversalUrl(
  whatsappPhone: string,
  message: string
): string {
  const cleanPhone = normalizeWhatsAppDigits(whatsappPhone);
  const encodedMessage = encodeURIComponent(message);
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodedMessage}`
    : `https://wa.me/?text=${encodedMessage}`;
}

/**
 * Synchronously opens WhatsApp from a user click so iOS Safari / popup blockers never block it.
 */
export function openWhatsAppChat(
  whatsappPhone: string,
  message: string,
  mode: "desktop" | "web" = "desktop"
): void {
  const url =
    mode === "web"
      ? buildWhatsAppWebUrl(whatsappPhone, message)
      : buildWhatsAppUniversalUrl(whatsappPhone, message);
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    window.location.assign(url);
  }
}

export interface IndianPhoneInfo {
  formatted: string;
  waDigits: string;
  isLandline: boolean;
}

/**
 * Normalizes Indian business phone numbers into "+91 XXXXX XXXXX" display &
 * flags STD landlines (e.g. "0172...", "011...", non-6/7/8/9 prefixes) with isLandline.
 */
export function inspectIndianPhone(
  phone: string,
  whatsappPhone?: string
): IndianPhoneInfo {
  const raw = (phone || whatsappPhone || "").trim();
  const digits = (whatsappPhone || phone || "").replace(/\D/g, "");

  if (!digits) {
    return { formatted: raw || "No phone", waDigits: "", isLandline: true };
  }

  let national = digits;
  if (digits.startsWith("91") && digits.length === 12) {
    national = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length >= 10) {
    national = digits.slice(1);
  }

  const isValidMobile = /^[6-9]\d{9}$/.test(national);
  if (isValidMobile) {
    return {
      formatted: `+91 ${national.slice(0, 5)} ${national.slice(5)}`,
      waDigits: `91${national}`,
      isLandline: false,
    };
  }

  return {
    formatted: raw || digits,
    waDigits: digits.startsWith("0") ? `91${digits.slice(1)}` : digits,
    isLandline: true,
  };
}
