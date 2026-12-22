export const MARKETPLACE_ENABLED_SETTING_KEY = 'marketplace_enabled';

export type MarketplaceEnabledSetting = {
  enabled: boolean;
};

export const DEFAULT_MARKETPLACE_ENABLED_SETTING: MarketplaceEnabledSetting = {
  enabled: false,
};

export type PublicShopCard = {
  slug: string;
  name: string;
  logoUrl: string | null;
};

export type PublicProductCard = {
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  imageUrl: string | null;
  shop: PublicShopCard;
};
