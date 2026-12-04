// Catálogo estático de comunidades autónomas y provincias con los códigos INE.

export interface Comunidad {
  code: string; // CODAUTO del INE (2 dígitos)
  nombre: string;
  /** Textos (normalizados) con los que aparece en la cabecera de la tabla de fiestas del BOE */
  boeAliases: string[];
}

export const COMUNIDADES: Comunidad[] = [
  { code: "01", nombre: "Andalucía", boeAliases: ["andalucia"] },
  { code: "02", nombre: "Aragón", boeAliases: ["aragon"] },
  { code: "03", nombre: "Principado de Asturias", boeAliases: ["asturias", "principado de asturias"] },
  { code: "04", nombre: "Illes Balears", boeAliases: ["illes balears", "baleares"] },
  { code: "05", nombre: "Canarias", boeAliases: ["canarias"] },
  { code: "06", nombre: "Cantabria", boeAliases: ["cantabria"] },
  { code: "07", nombre: "Castilla y León", boeAliases: ["castilla y leon"] },
  { code: "08", nombre: "Castilla-La Mancha", boeAliases: ["castilla la mancha"] },
  { code: "09", nombre: "Cataluña", boeAliases: ["cataluna"] },
  { code: "10", nombre: "Comunitat Valenciana", boeAliases: ["comunitat valenciana", "comunidad valenciana"] },
  { code: "11", nombre: "Extremadura", boeAliases: ["extremadura"] },
  { code: "12", nombre: "Galicia", boeAliases: ["galicia"] },
  { code: "13", nombre: "Comunidad de Madrid", boeAliases: ["com madrid", "com de madrid", "comunidad de madrid"] },
  { code: "14", nombre: "Región de Murcia", boeAliases: ["region murcia", "region de murcia"] },
  { code: "15", nombre: "Comunidad Foral de Navarra", boeAliases: ["c foral navarra", "navarra", "comunidad foral de navarra"] },
  { code: "16", nombre: "País Vasco", boeAliases: ["pais vasco"] },
  { code: "17", nombre: "La Rioja", boeAliases: ["la rioja"] },
  { code: "18", nombre: "Ceuta", boeAliases: ["ciudad de ceuta", "ceuta"] },
  { code: "19", nombre: "Melilla", boeAliases: ["ciudad de melilla", "melilla"] },
];

export const PROVINCIAS: Record<string, string> = {
  "01": "Araba/Álava", "02": "Albacete", "03": "Alicante/Alacant", "04": "Almería",
  "05": "Ávila", "06": "Badajoz", "07": "Illes Balears", "08": "Barcelona",
  "09": "Burgos", "10": "Cáceres", "11": "Cádiz", "12": "Castellón/Castelló",
  "13": "Ciudad Real", "14": "Córdoba", "15": "A Coruña", "16": "Cuenca",
  "17": "Girona", "18": "Granada", "19": "Guadalajara", "20": "Gipuzkoa",
  "21": "Huelva", "22": "Huesca", "23": "Jaén", "24": "León",
  "25": "Lleida", "26": "La Rioja", "27": "Lugo", "28": "Madrid",
  "29": "Málaga", "30": "Murcia", "31": "Navarra", "32": "Ourense",
  "33": "Asturias", "34": "Palencia", "35": "Las Palmas", "36": "Pontevedra",
  "37": "Salamanca", "38": "Santa Cruz de Tenerife", "39": "Cantabria", "40": "Segovia",
  "41": "Sevilla", "42": "Soria", "43": "Tarragona", "44": "Teruel",
  "45": "Toledo", "46": "Valencia/València", "47": "Valladolid", "48": "Bizkaia",
  "49": "Zamora", "50": "Zaragoza", "51": "Ceuta", "52": "Melilla",
};

/**
 * Capital de cada provincia (código INE del municipio). Ceuta y Melilla son a la vez
 * provincia, municipio y ciudad autónoma. Verificado contra la relación del INE 2026.
 */
export const CAPITALES: Record<string, string> = {
  "01": "01059", "02": "02003", "03": "03014", "04": "04013", "05": "05019", "06": "06015",
  "07": "07040", "08": "08019", "09": "09059", "10": "10037", "11": "11012", "12": "12040",
  "13": "13034", "14": "14021", "15": "15030", "16": "16078", "17": "17079", "18": "18087",
  "19": "19130", "20": "20069", "21": "21041", "22": "22125", "23": "23050", "24": "24089",
  "25": "25120", "26": "26089", "27": "27028", "28": "28079", "29": "29067", "30": "30030",
  "31": "31201", "32": "32054", "33": "33044", "34": "34120", "35": "35016", "36": "36038",
  "37": "37274", "38": "38038", "39": "39075", "40": "40194", "41": "41091", "42": "42173",
  "43": "43148", "44": "44216", "45": "45168", "46": "46250", "47": "47186", "48": "48020",
  "49": "49275", "50": "50297", "51": "51001", "52": "52001",
};
