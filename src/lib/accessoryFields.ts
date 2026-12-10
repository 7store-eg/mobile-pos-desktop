export type FieldDef = {
  key: string;
  label: string;
  placeholder?: string;
  type?: "text" | "number" | "select";
  options?: string[];
};

export type GroupSchema = {
  /** matches the category name the shop owner typed */
  match: RegExp;
  title: string;
  fields: FieldDef[];
};

/** Every family a phone shop sells, with only the fields that make sense for it. */
export const GROUPS: GroupSchema[] = [
  {
    match: /موبايل|تليفون|هاتف|تابلت|جهاز/,
    title: "بيانات الجهاز",
    fields: [], // device fields are rendered by the products form itself
  },
  {
    match: /شاحن|شواحن|محول/,
    title: "بيانات الشاحن",
    fields: [
      { key: "charger_type", label: "نوع الشاحن", type: "select", options: ["سلك شاحن", "راس شاحن", "شاحن كامل"] },
      { key: "watt", label: "الواط / الأمبير", placeholder: "25W أو 2A" },
      { key: "connector", label: "نوع الوصلة", type: "select", options: ["USB-C", "Lightning", "micro USB", "USB-A"] },
      { key: "cable_length", label: "طول السلك (متر)", placeholder: "1، 1.5، 2" },
    ],
  },
  {
    match: /بطار/,
    title: "بيانات البطارية",
    fields: [
      { key: "capacity_mah", label: "السعة (mAh)", type: "number", placeholder: "3000" },
      { key: "fits_device", label: "الجهاز المناسب", placeholder: "A10، J7، Y9..." },
    ],
  },
  {
    match: /جراب|جرابات|كفر/,
    title: "بيانات الجراب",
    fields: [
      { key: "fits_device", label: "الموديل المناسب", placeholder: "A54، Y9 Prime..." },
      { key: "cover_type", label: "النوع", type: "select", options: ["سيليكون", "شفاف", "جلد", "كتاب", "مقاوم للصدمات"] },
      { key: "color", label: "اللون", placeholder: "أسود، أزرق..." },
    ],
  },
  {
    match: /اسكرين|سكرين|شاشة|حماية/,
    title: "بيانات الاسكرين",
    fields: [
      { key: "fits_device", label: "الموديل المناسب", placeholder: "A54، Y9 Prime..." },
      { key: "screen_type", label: "النوع", type: "select", options: ["زجاج", "فيلم", "برايفسي"] },
    ],
  },
  {
    match: /سماع|هيدفون|ايرفود/,
    title: "بيانات السماعة",
    fields: [
      { key: "sound_type", label: "النوع", type: "select", options: ["سلك", "بلوتوث"] },
      { key: "connector", label: "نوع الوصلة", type: "select", options: ["USB-C", "Lightning", "3.5mm"] },
      { key: "battery_hours", label: "مدة البطارية (ساعات)", placeholder: "6" },
    ],
  },
  {
    match: /باور|باوربانك|باور بانك/,
    title: "بيانات الباور بانك",
    fields: [
      { key: "capacity_mah", label: "السعة (mAh)", type: "number", placeholder: "10000" },
      { key: "watt", label: "الواط / السرعة", placeholder: "18W" },
      { key: "ports", label: "عدد المخارج", placeholder: "2" },
    ],
  },
  {
    match: /حامل|حوامل|ستاند/,
    title: "بيانات الحامل",
    fields: [
      { key: "holder_type", label: "النوع", type: "select", options: ["سيارة", "مكتب", "حائط", "سيلفي"] },
      { key: "fits_device", label: "الموديل المناسب", placeholder: "كل الموبايلات" },
    ],
  },
];

/** A charger must never be asked for storage or battery health. */
export function schemaFor(category?: string | null): GroupSchema | null {
  if (!category) return null;
  return GROUPS.find((g) => g.match.test(category)) || null;
}

export function isDeviceCategory(category?: string | null) {
  const g = schemaFor(category);
  return !!g && g.title === "بيانات الجهاز";
}
