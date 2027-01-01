/**
 * Address field suggestions (datalist) for the structured shop address.
 *
 * The project has no Google Maps API key configured, and a Places
 * autocomplete would silently break offline/Electron boots. Native
 * `<datalist>` suggestions give the same feel — type to filter, pick to
 * fill — with zero network dependency, and free text stays allowed
 * (datalist never restricts the value).
 */

const COUNTRIES: Record<string, string[]> = {
  ar: [
    "مصر",
    "السعودية",
    "الإمارات",
    "الكويت",
    "قطر",
    "البحرين",
    "عُمان",
    "الأردن",
    "لبنان",
    "فلسطين",
    "سوريا",
    "العراق",
    "المغرب",
    "الجزائر",
    "تونس",
    "ليبيا",
    "السودان",
    "اليمن",
  ],
  en: [
    "Egypt",
    "Saudi Arabia",
    "United Arab Emirates",
    "Kuwait",
    "Qatar",
    "Bahrain",
    "Oman",
    "Jordan",
    "Lebanon",
    "Palestine",
    "Syria",
    "Iraq",
    "Morocco",
    "Algeria",
    "Tunisia",
    "Libya",
    "Sudan",
    "Yemen",
  ],
};

/** Egyptian governorates (primary market) + major Arab-city fallbacks. */
const CITIES: Record<string, string[]> = {
  ar: [
    "القاهرة",
    "الجيزة",
    "الإسكندرية",
    "الدقهلية",
    "البحيرة",
    "الغربية",
    "الشرقية",
    "القليوبية",
    "المنوفية",
    "كفر الشيخ",
    "دمياط",
    "بورسعيد",
    "الإسماعيلية",
    "السويس",
    "الفيوم",
    "بني سويف",
    "المنيا",
    "أسيوط",
    "سوهاج",
    "قنا",
    "الأقصر",
    "أسوان",
    "البحر الأحمر",
    "مطروح",
    "شمال سيناء",
    "جنوب سيناء",
    "الوادي الجديد",
    "الرياض",
    "جدة",
    "دبي",
    "أبو ظبي",
    "الدوحة",
    "مدينة الكويت",
    "عمّان",
    "مسقط",
    "المنامة",
  ],
  en: [
    "Cairo",
    "Giza",
    "Alexandria",
    "Dakahlia",
    "Beheira",
    "Gharbia",
    "Sharqia",
    "Qalyubia",
    "Monufia",
    "Kafr El Sheikh",
    "Damietta",
    "Port Said",
    "Ismailia",
    "Suez",
    "Faiyum",
    "Beni Suef",
    "Minya",
    "Assiut",
    "Sohag",
    "Qena",
    "Luxor",
    "Aswan",
    "Red Sea",
    "Matrouh",
    "North Sinai",
    "South Sinai",
    "New Valley",
    "Riyadh",
    "Jeddah",
    "Dubai",
    "Abu Dhabi",
    "Doha",
    "Kuwait City",
    "Amman",
    "Muscat",
    "Manama",
  ],
};

export function getAddressSuggestions(language: string | undefined): {
  countries: string[];
  cities: string[];
} {
  const lang = (language || "ar").startsWith("en") ? "en" : "ar";
  return { countries: COUNTRIES[lang], cities: CITIES[lang] };
}
