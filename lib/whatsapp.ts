import type { ScrapedLead } from "./types";

/**
 * Replaces dynamic template variables such as:
 * {{business_name}}, {{city}}, {{demo_link}}, {business_name}, {cafe_name}, {location}, {phone}
 */
export function renderPitchMessage(
  template: string,
  businessTitle: string,
  location?: string,
  lead?: Partial<ScrapedLead>,
  demoLink?: string
): string {
  const safeTitle = businessTitle.trim();
  const safeCity = (location || "your area").trim();
  const safeDemo = demoLink?.trim();

  let rendered = template
    .replace(/\{\{business_name\}\}/gi, safeTitle)
    .replace(/\{cafe_name\}/gi, safeTitle)
    .replace(/\{business_name\}/gi, safeTitle)
    .replace(/\{\{city\}\}/gi, safeCity)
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

/**
 * Builds the native macOS WhatsApp Desktop protocol URL:
 * whatsapp://send?phone={phone}&text={encodedMessage}
 */
export function buildWhatsAppDesktopUrl(
  whatsappPhone: string,
  message: string
): string {
  const cleanPhone = whatsappPhone.replace(/\D/g, "");
  const encodedMessage = encodeURIComponent(message);
  return `whatsapp://send?phone=${cleanPhone}&text=${encodedMessage}`;
}

/**
 * Builds universal WhatsApp Web link:
 * https://web.whatsapp.com/send?phone={phone}&text={encodedMessage}
 */
export function buildWhatsAppWebUrl(
  whatsappPhone: string,
  message: string
): string {
  const cleanPhone = whatsappPhone.replace(/\D/g, "");
  const encodedMessage = encodeURIComponent(message);
  return `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMessage}`;
}

/**
 * Builds universal wa.me deep link (works seamlessly on mobile Android & iOS browsers):
 * https://wa.me/{phone}?text={encodedMessage}
 */
export function buildWhatsAppUniversalUrl(
  whatsappPhone: string,
  message: string
): string {
  const cleanPhone = whatsappPhone.replace(/\D/g, "");
  const encodedMessage = encodeURIComponent(message);
  return `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
}
