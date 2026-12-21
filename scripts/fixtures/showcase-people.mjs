/**
 * Fictional people and places for the isolated Egyptian OneMed showcase.
 * This identity and record model contains no passwords.
 * Contacts use the reserved .example namespace. No phone, street number, map
 * pin, government ID or real-world license is borrowed for this scenario.
 */
export { SHOWCASE_GENERATION as GENERATION } from "./showcase-version.mjs";
export const DOMAIN = "onemed.example";
// Stable IDs keep grants, visits, orders and chats attached to the same people.
export const ref = (slug) => "sc2_" + slug;
export const dual = (en, ar) => en + " / " + ar;

export const PLACES = {
  harbor: ref("hospital_harbor"), garden: ref("hospital_garden"),
  lab: ref("lab_lantern"), pending: ref("lab_lotus"),
  quay: ref("pharmacy_quay"), seedling: ref("pharmacy_seedling"), bridge: ref("pharmacy_bridge"),
};

const institutions = [
  // id, type, name EN, name AR, synthetic location, city, status
  [PLACES.harbor, "hospital", "OneMed Sporting Hospital", "مستشفى ون ميد سبورتنج", "Sporting / سبورتنج", "Alexandria", "active"],
  [PLACES.garden, "hospital", "OneMed Pyramids Hospital", "مستشفى ون ميد الهرم", "Al Haram / الهرم", "Giza", "active"],
  [PLACES.lab, "lab", "OneMed Sidi Gaber Lab", "معمل ون ميد سيدي جابر", "Sidi Gaber / سيدي جابر", "Alexandria", "active"],
  [PLACES.pending, "lab", "OneMed Dokki Lab", "معمل ون ميد الدقي", "Dokki / الدقي", "Giza", "pending"],
  [PLACES.quay, "pharmacy", "OneMed Sporting Pharmacy", "صيدلية ون ميد سبورتنج", "Sporting / سبورتنج", "Alexandria", "active", "24/7"],
  [PLACES.seedling, "pharmacy", "OneMed Sidi Gaber Pharmacy", "صيدلية ون ميد سيدي جابر", "Sidi Gaber / سيدي جابر", "Alexandria", "active", "08:00 - 21:00"],
  [PLACES.bridge, "pharmacy", "OneMed Al Haram Pharmacy", "صيدلية ون ميد الهرم", "Al Haram / الهرم", "Giza", "active", "09:00 - 23:00"],
];

// slug, English / Arabic display names, sex, DOB, topology. These are
// written scenario characters, not a sample drawn from any existing store.
const patients = [
  ["nouran", "Nouran Hatem Selim", "نوران حاتم سليم", "female", "1984-04-19", "harbor"],
  ["ramy", "Ramy Ashraf Lotfy", "رامي أشرف لطفي", "male", "1971-08-09", "harbor"],
  ["hanan", "Hanan Magdy Wahib", "حنان مجدي وهيب", "female", "1963-11-12", "harbor"],
  ["ossama", "Ossama Gamal Kamel", "أسامة جمال كامل", "male", "1993-02-16", "harbor"],
  ["soraya", "Soraya Emad Fayez", "ثريا عماد فايز", "female", "1989-07-22", "harbor"],
  ["bassem", "Bassem Wadie Sabet", "باسم وديع ثابت", "male", "1978-05-03", "harbor"],
  ["nermine", "Nermine Saad Ghaly", "نرمين سعد غالي", "female", "1982-12-14", "harbor"],
  ["adham", "Adham Safwat Helmy", "أدهم صفوت حلمي", "male", "1996-10-28", "harbor"],
  ["mai", "Mai Bahaa Nofal", "مي بهاء نوفل", "female", "2001-01-21", "harbor"],
  ["shenouda", "Shenouda Nagi Fares", "شنودة ناجي فارس", "male", "1956-09-26", "harbor"],
  ["rabia", "Rabia Hazem Elwan", "رابعة حازم علوان", "female", "1975-03-17", "garden"],
  ["sameh", "Sameh Albert Habib", "سامح ألبرت حبيب", "male", "1986-06-30", "garden"],
  ["lamia", "Lamia Fekry Barakat", "لمياء فكري بركات", "female", "1968-06-15", "garden"],
  ["anas", "Anas Nader Zaki", "أنس نادر زكي", "male", "1990-03-28", "garden"],
  ["ghada", "Ghada Karam Fouad", "غادة كرم فؤاد", "female", "1999-07-02", "garden"],
  ["hisham", "Hisham Kamal Anwar", "هشام كمال أنور", "male", "1959-12-07", "garden"],
];

// Each staff login belongs to a person rather than to an institution or role.
const staff = [
  ["farida", "Dr. Farida Younes", "د. فريدة يونس", "doctor", "harbor"],
  ["mazen", "Mazen Wadie", "مازن وديع", "lab_staff", "lab"],
  ["reem", "Reem Galal", "ريم جلال", "pharmacy", "quay"],
  ["hala", "Hala Shahin", "هالة شاهين", "hospital_admin", "harbor"],
  ["tarek", "Tarek Mansour", "طارق منصور", "admin", null],
  ["magda", "Dr. Magda Amin", "د. ماجدة أمين", "doctor", "harbor"],
  ["salah", "Dr. Salah Nazmy", "د. صلاح نظمي", "doctor", "garden"],
  ["fady", "Fady Bahgat", "فادي بهجت", "pharmacy", "seedling"],
  ["soha", "Soha Wahba", "سهى وهبة", "pharmacy", "bridge"],
  ["dina", "Dina Kamal", "دينا كمال", "hospital_admin", "garden"],
];

const workTitles = {
  farida: dual("Consultant physician", "طبيبة استشارية"),
  mazen: dual("Laboratory technologist", "أخصائي مختبر"),
  reem: dual("Pharmacy supervisor", "مشرفة الصيدلية"),
  hala: dual("Hospital operations manager", "مديرة تشغيل المستشفى"),
  tarek: dual("Platform operations administrator", "مسؤول تشغيل المنصة"),
  magda: dual("Family physician", "طبيبة أسرة"),
  salah: dual("General practitioner", "طبيب عام"),
  fady: dual("Pharmacist", "صيدلي"),
  soha: dual("Pharmacist", "صيدلانية"),
  dina: dual("Hospital roster coordinator", "منسقة شؤون موظفي المستشفى"),
};

function emailFor(englishName) {
  const names = englishName.replace(/^Dr\. /, "").toLowerCase().split(" ");
  return names[0] + "." + names.at(-1) + "@" + DOMAIN;
}

export const PATIENTS = patients.map(([slug, en, ar, gender, dateOfBirth, site]) => ({
  uid: ref(slug), slug, name: en, nameEn: en, nameAr: ar, role: "patient",
  email: emailFor(en), site, gender, dateOfBirth,
}));
export const STAFF = staff.map(([slug, en, ar, role, site]) => ({
  uid: ref(slug), slug, name: en, nameEn: en, nameAr: ar, role, email: emailFor(en), workTitle: workTitles[slug],
  ...(site ? { institutionId: PLACES[site] } : {}),
  ...(["hospital_admin", "pharmacy", "lab_staff"].includes(role) ? { organizationAdmin: true } : {}),
}));
export const PLACED_ORGS = institutions.map(([id, kind, en, ar, address, city, state, hours], n) => ({
  id, name: en, nameEn: en, nameAr: ar, city, address, organizationType: kind, organizationStatus: state,
  type: kind === "lab" ? "laboratory" : kind, active: state === "active", verified: state === "active",
  licenseNumber: "FIXTURE-" + kind.toUpperCase() + "-" + String(n + 1).padStart(2, "0"),
  contactEmail: id.slice(4).replaceAll("_", ".") + "@" + DOMAIN,
  ...(kind === "pharmacy" ? { institutionId: id, status: "approved", hours, openingHours: hours } : {}),
  ...(kind === "hospital" ? {
    permissionFlags: { manageStaff: true, manageDepartments: true, inviteDoctors: true },
    limits: { maxStaff: 18, maxDoctors: 12, maxDepartments: 6 },
  } : { permissionFlags: {}, limits: {} }),
}));
