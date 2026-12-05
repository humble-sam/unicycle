// Flats / rooms / PG (round 3, change 1): shared constants and types. Flats are marketplace listings with
// category "flats"; `price` is the monthly rent. The server validates the same enums (modules/marketplace/listings.js).

export const FLATS = "flats";
export const FLAT_TYPES = ["flat", "room", "pg"] as const;
export const FURNISHING = ["unfurnished", "semi", "fully"] as const;
export const TENANTS = ["any", "boys", "girls", "family"] as const;
export const AMENITIES: { id: string; label: string }[] = [
  { id: "wifi", label: "Wi-Fi" }, { id: "ac", label: "AC" }, { id: "parking", label: "Parking" }, { id: "power-backup", label: "Power backup" },
  { id: "laundry", label: "Laundry" }, { id: "meals", label: "Meals" }, { id: "kitchen", label: "Kitchen" }, { id: "attached-bathroom", label: "Attached bathroom" },
  { id: "geyser", label: "Geyser" }, { id: "security", label: "Security" }, { id: "lift", label: "Lift" }, { id: "housekeeping", label: "Housekeeping" },
  { id: "water-purifier", label: "Water purifier" }, { id: "tv", label: "TV" }, { id: "fridge", label: "Fridge" }, { id: "gym", label: "Gym" },
];

export type FlatType = (typeof FLAT_TYPES)[number];
export interface FlatInfo {
  type: FlatType; rent: number; deposit: number | null; furnishing: (typeof FURNISHING)[number]; bedrooms: number | null; bathrooms: number | null;
  locality: string; availableFrom: string | null; preferredTenant: (typeof TENANTS)[number]; amenities: string[];
}

/** Listing as returned by /api/products (only the fields the UI uses). */
export interface Listing {
  id: string; title: string; description?: string | null; price: number; category: string; images: string[];
  condition: "like-new" | "good" | "well-used"; negotiable: boolean; created_at: string; seller_name?: string; seller_college: string | null;
  city?: string | null; visibility: "college" | "city"; is_active: boolean; is_mine: boolean; is_sold?: boolean; flat?: FlatInfo | null;
}

export const isFlat = (l: { category?: string }) => l.category === FLATS;
export const amenityLabel = (id: string) => AMENITIES.find((a) => a.id === id)?.label || id;
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
