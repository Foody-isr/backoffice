/** Restaurant feature names shared by the estimator and provider reports. */
export const features: Record<string, string> = {
  assistant: 'Foody AI',
  dashboard: 'Dashboard creation',
  assistant_guide: 'Guides in Foody AI',
  web_search: 'Web search',
  guest_order: 'Guest ordering assistant',
  guest_preview: 'Ordering assistant preview',
  menu_import: 'Menu import',
  menu_image: 'Menu image generation',
  menu_image_edit: 'Menu image editing',
  stock_delivery: 'Delivery note import',
  stock_ocr: 'Document text recognition',
  stock_voice: 'Voice delivery import',
  stock_hints: 'Delivery format analysis',
  stock_chat: 'Delivery note corrections',
  recipe_import: 'Recipe import',
  lab_image: 'Recipe images',
  lab_recipe: 'Recipe generation',
  lab_refine: 'Recipe refinement',
  translation: 'Automatic translation',
  support: 'Public help',
  icons: 'Icon library',
}
/** Tariff units correspond to counters returned by the API. */
export const unitLabels: Record<string, string> = {
  call: 'Successful call', tokens: '1,000 AI tokens', minute: 'Audio minute', page: 'OCR page',
  image: 'Image', characters: '1,000 characters', search: 'Web search',
}

/** Display commercial estimates in ILS before VAT. */
export const ils = new Intl.NumberFormat('en-IL', { style: 'currency', currency: 'ILS' })
