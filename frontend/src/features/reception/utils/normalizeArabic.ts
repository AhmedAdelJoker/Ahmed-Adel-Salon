/**
 * normalizeArabic — توحيد شكل الحروف للبحث بغض النظر عن كتابة الهمزة
 * (أ، إ، آ، ا) والتاء المربوطة والياء، في الاسم المخزّن أو في نص البحث.
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[أإآ]/g, "ا")
    .replace(/[ة]/g, "ه")
    .replace(/[ى]/g, "ي")
    .toLowerCase()
    .trim();
}
