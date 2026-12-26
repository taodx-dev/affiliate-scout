export interface Product {
  /** Stable within one provider, use it to avoid duplicates. */
  id: string;
  name: string;
  /** Product page at the shop. */
  url: string;
  /** Link that pays a commission. Null means none was issued. */
  affiliateUrl: string | null;
  imageUrl: string | null;
  /** What the buyer pays now. */
  price: number | null;
  originalPrice: number | null;
  currency: string;
  merchant: string;
  category: string | null;
  description: string | null;
  /** 0 to 5, null when the shop does not say. */
  rating: number | null;
  sold: number | null;
  /** 0.1 is 10%. */
  commissionRate: number | null;
}

/** Reads one page and returns its text. Swap it to add caching or a proxy. */
export type Load = (url: string) => Promise<{ url: string; body: string }>;
