export type CurrencyCode = 'LKR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'INR' | 'SGD' | 'AUD' | 'JPY';

export type NavTab =
  | 'builder'
  | 'quotations'
  | 'pipeline'
  | 'catalog'
  | 'crm'
  | 'presets'
  | 'analytics'
  | 'studio3d'
  | 'settings';

export type QuotationStatus =
  | 'Draft'
  | 'Sent'
  | 'Approved'
  | 'In Progress'
  | 'Delivered'
  | 'Paid'
  | 'Declined'
  | 'Rejected';

export type PackageTierName = 'Standard' | 'Pro' | 'Enterprise';

export type AssetType = 'logo' | 'watermark' | 'border' | 'signature' | 'letterhead' | 'seal';

export type ConflictStrategy = 'smart-merge' | 'local-wins' | 'cloud-wins';

export type DensityMode = 'compact' | 'comfortable' | 'spacious';

export type DocumentMode = 'quotation' | 'invoice' | 'note';

export interface OfflineMutation {
  id: string;
  collection: 'items' | 'customers' | 'presets' | 'quotations' | 'emailTemplates' | 'publicQuotes';
  action: 'upsert' | 'delete';
  recordId: string;
  payload?: unknown;
  queuedAt: string;
}

export interface EmailTemplate {
  id: string;
  ownerId: string;
  name: string;
  subject: string;
  body: string;
  includeQuoteNumber: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ElementTransform {
  x: number; // px offset
  y: number; // px offset
  scale: number; // 0.3 to 2.5
  rotation: number; // degrees -180 to 180
  opacity: number; // 0 to 1
}

export interface PdfBrandingConfig {
  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  taxNumber: string;
  customHeaderText: string;
  customFooterText: string;
  defaultLogoUrl: string;
}

export interface BankDetailsConfig {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branchName: string;
  swiftCode?: string;
}

export type QrLogoBrandingStyle = 'minimal' | 'classic' | 'professional';

export interface QrVerificationConfig {
  portalTitle: string;
  verifiedBadgeText: string;
  accentColor: string;
  supportNote: string;
  allowClientPdfDownload: boolean;
  allowClientPngDownload?: boolean;
  showQrOnWeb?: boolean;
  enablePublicAiAgent: boolean;
  aiGreeting: string;
  inquiryHeading?: string;
  contactPhone?: string;
  contactEmail?: string;
  contactWhatsApp?: string;
  bannerSubtitle?: string;
  footerEncryptionBadge?: string;
  allowVolumeSimulator?: boolean;
  allowCurrencySwitch?: boolean;
  enableClientResponseActions?: boolean;
  showVerificationHash?: boolean;
  portalThemePreference?: 'match-user' | 'light-glass' | 'dark-glass';
  customHeroBadge?: string;
  announcementBanner?: string;
  showValidityCountdown?: boolean;
  allowClientCsvExport?: boolean;
  showQuickSummaryCards?: boolean;
  customCtaLabel?: string;
  customCtaUrl?: string;
  portalHeaderStyle?: 'glass-pill' | 'centered-executive' | 'compact-bar';
  portalTintStyle?: 'crystal' | 'ocean' | 'emerald' | 'slate';
  portalGlassIntensity?: 'subtle' | 'crystal' | 'deep';
  portalButtonRadius?: 'pill' | 'rounded' | 'soft';
  qrLogoStyle?: QrLogoBrandingStyle;
  qrSectionOrder?: QrPortalSectionId[];
}

export type A4SectionId =
  | 'header'
  | 'client'
  | 'specs'
  | 'items'
  | 'totals'
  | 'bank'
  | 'signature'
  | 'footer';

export type QrPortalSectionId =
  | 'announcement'
  | 'kpis'
  | 'simulator'
  | 'approval'
  | 'document'
  | 'contact';

export type SectionLabelKey =
  | 'preparedFor'
  | 'clientContact'
  | 'paymentTerms'
  | 'bankDetails'
  | 'amountInWords'
  | 'salesRep'
  | 'authorizedSignature'
  | 'subtotal'
  | 'netTotal'
  | 'notes';

export type SectionLabelsMap = Record<SectionLabelKey, string>;

export type ProductThumbnailSize = 'sm' | 'md' | 'lg' | 'xl';

export interface GlobalLayoutStyleDefaults {
  headerBannerStyle: 'split' | 'top-band' | 'frosted-card' | 'minimal-line';
  paperFrameStyle: 'none' | 'clean-line' | 'double-formal' | 'accent-bar' | 'corner-brackets';
  fontFamily: 'sans' | 'serif' | 'mono';
  tableStyle: 'modern' | 'striped' | 'bordered';
  layoutDensity: 'compact' | 'balanced' | 'executive';
  cornerStyle: 'rounded' | 'pill-headers' | 'sharp';
  accentColorOverride: string;
  secondaryColorOverride: string;
  paperBgColor: string;
  tableHeaderBgOverride: string;
  textColorOverride: string;
  textAlignment: 'left' | 'center' | 'right';
  typographyScale: number;
  paperPaddingPx: number;
  footerDisclaimer: string;
  showBankDetails: boolean;
  // Granular Item Column & Section Visibility Defaults
  showItemNumbers?: boolean;
  showProductThumbnails?: boolean;
  productThumbnailSize?: ProductThumbnailSize;
  showSkuColumn?: boolean;
  showItemDescription?: boolean;
  showItemQuantity?: boolean;
  showItemUnit?: boolean;
  showItemUnitPrice?: boolean;
  showDiscountColumn?: boolean;
  showItemLineTotal?: boolean;
  showFinancialSummary?: boolean;
  showCommercialSpecsRow?: boolean;
  showNotesBlock?: boolean;
  showClientAddressBlock?: boolean;
  showCompanyContactHeader?: boolean;
  // Quotation Workspace Defaults
  showQuoteValidityBadge?: boolean;
  showQuoteAcceptanceBox?: boolean;
  // Invoice Workspace Defaults
  invoicePaymentStamp?: 'none' | 'UNPAID' | 'PAID' | 'PARTIAL' | 'OVERDUE' | 'PROFORMA';
  showInvoiceDueHighlight?: boolean;
  showInvoiceRemittanceStrip?: boolean;
  // Notice Workspace Defaults
  showNoticeRecipientBlock?: boolean;
  noticeSubjectStyle?: 'accent-left' | 'tinted-card' | 'minimal-underline' | 'solid-banner';
  noticeCategoryBadge?: string;
  noticeLineSpacing?: 'compact' | 'comfortable' | 'relaxed';
  noticeItemsLayout?: 'cards' | 'table';
  showNoticeItemsTotal?: boolean;
}

export interface NumberPatternModeConfig {
  prefix: string;
  suffix: string;
  pattern: string;
  nextSequence: number;
  padLength: number;
}

export interface NumberGeneratorConfig {
  quotation: NumberPatternModeConfig;
  invoice: NumberPatternModeConfig;
  note: NumberPatternModeConfig;
  autoSyncActivePreview?: boolean;
}

export type ValidityPresetOption = '30d' | '1y' | 'custom';

export interface ValidityDefaultsConfig {
  defaultPreset: ValidityPresetOption;
  customDays: number;
}

export interface GlobalDocumentDefaults {
  sectionLabels: SectionLabelsMap;
  layoutStyling: GlobalLayoutStyleDefaults;
  bankDetails: BankDetailsConfig;
  numberGenerator: NumberGeneratorConfig;
  validityDefaults: ValidityDefaultsConfig;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  verifiedPhones?: string[];
  companyEmail: string;
  taxNumber: string;
  defaultCurrency: CurrencyCode;
  pdfBranding: PdfBrandingConfig;
  qrVerificationConfig: QrVerificationConfig;
  documentDefaults?: GlobalDocumentDefaults;
  conflictStrategy?: ConflictStrategy;
  onboardingCompleted: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CatalogItem {
  id: string;
  ownerId: string;
  name: string;
  sku: string;
  category: string;
  unitPrice: number; // Stored in LKR base currency
  unit: string;
  weight?: string;
  material?: string;
  stockLevel: number;
  reorderPoint: number;
  description?: string;
  imageDataUrl?: string;
  deleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  ownerId: string;
  businessName: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  taxNumber: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PresetLayoutConfig {
  showLogo: boolean;
  logoUrl: string;
  logoTransform: ElementTransform;
  showCompanyTaxDetails: boolean;
  showVatNumber: boolean;
  showDiscountColumn: boolean;
  showProductThumbnails: boolean;
  productThumbnailSize?: ProductThumbnailSize;
  showPaymentTerms: boolean;
  showSignatureBlock: boolean;
  showFooterDisclaimer: boolean;
  showQrCodeFooter: boolean; // Explicit toggle — off by default in editor unless enabled
  customQrUrl: string;
  qrLabel: string;
  showWatermark: boolean;
  watermarkImageUrl: string;
  watermarkText: string;
  watermarkTransform: ElementTransform;
  showBottomBorder: boolean;
  bottomBorderImageUrl: string;
  bottomBorderSvg: string;
  bottomBorderHeightPx: number;
  bottomBorderTransform: ElementTransform;
  emptyLetterheadMode: boolean;
  letterheadImageUrl: string;
  letterheadTopPaddingMm: number;
  letterheadBottomPaddingMm: number;
  headerBannerStyle: 'split' | 'top-band' | 'frosted-card' | 'minimal-line';
  paymentTerms: string;
  footerDisclaimer: string;
  documentTitle: string;
  fontFamily?: 'sans' | 'serif' | 'mono';
  tableStyle?: 'modern' | 'striped' | 'bordered';
  accentColorOverride?: string;
  secondaryColorOverride?: string;
  showOfficialSeal?: boolean;
  sealImageUrl?: string;
  sealTransform?: ElementTransform;
  showBankDetails?: boolean;
  showStatusRibbon?: boolean;
  statusRibbonText?: string;
  paperFrameStyle?: 'none' | 'clean-line' | 'double-formal' | 'accent-bar' | 'corner-brackets';
  layoutDensity?: 'compact' | 'balanced' | 'executive';
  cornerStyle?: 'rounded' | 'pill-headers' | 'sharp';
  showItemNumbers?: boolean;
  showSkuColumn?: boolean;
  showTotalInWords?: boolean;
  showPreparedBy?: boolean;
  sectionOrder?: A4SectionId[];
  sectionLabels?: Partial<
    Record<
      | 'preparedFor'
      | 'clientContact'
      | 'paymentTerms'
      | 'bankDetails'
      | 'amountInWords'
      | 'salesRep'
      | 'authorizedSignature'
      | 'subtotal'
      | 'netTotal'
      | 'notes',
      string
    >
  >;
  documentMode?: DocumentMode;
  folder?: string;
  textAlignment?: 'left' | 'center' | 'right';
  showCertificateBadge?: boolean;
  certificateBadgeText?: string;
  autoArrangeLayout?: boolean;
  typographyScale?: number;
  paperPaddingPx?: number;
  paperBgColor?: string;
  tableHeaderBgOverride?: string;
  textColorOverride?: string;
  companyNameOverride?: string;
  companyAddressOverride?: string;
  companyPhoneOverride?: string;
  companyEmailOverride?: string;
  companyTaxOverride?: string;
  // Granular Item Detail Visibility Toggles (Quotation, Invoice & Notice)
  showItemDescription?: boolean;
  showItemQuantity?: boolean;
  showItemUnit?: boolean;
  showItemUnitPrice?: boolean;
  showItemLineTotal?: boolean;
  showFinancialSummary?: boolean;
  showCommercialSpecsRow?: boolean;
  showNotesBlock?: boolean;
  showClientAddressBlock?: boolean;
  showCompanyContactHeader?: boolean;
  // Quotation Workspace Customizations
  showQuoteValidityBadge?: boolean;
  showQuoteAcceptanceBox?: boolean;
  // Invoice Workspace Customizations
  invoicePaymentStamp?: 'none' | 'UNPAID' | 'PAID' | 'PARTIAL' | 'OVERDUE' | 'PROFORMA';
  showInvoiceDueHighlight?: boolean;
  showInvoiceRemittanceStrip?: boolean;
  // Notice Workspace Customizations
  showNoticeRecipientBlock?: boolean;
  noticeSubjectStyle?: 'accent-left' | 'tinted-card' | 'minimal-underline' | 'solid-banner';
  noticeCategoryBadge?: string;
  noticeLineSpacing?: 'compact' | 'comfortable' | 'relaxed';
  noticeItemsLayout?: 'cards' | 'table';
  showNoticeItemsTotal?: boolean;
}

export interface TemplatePreset {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  tags: string[];
  isOfficial?: boolean;
  accentColor: string;
  secondaryColor: string;
  layoutStyle: 'official' | 'liquid-glass' | 'executive' | 'minimal' | 'bold-industrial';
  config: PresetLayoutConfig;
  createdAt: string;
  updatedAt: string;
}

export interface BrandAsset {
  id: string;
  ownerId: string;
  name: string;
  assetType: AssetType;
  dataUrl: string;
  defaultOpacity: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationLineItem {
  id: string;
  catalogItemId?: string;
  name: string;
  sku: string;
  description?: string;
  quantity: number;
  unit: string;
  unitMultiplier: number; // e.g., 1 for Pairs, 10 for Packs, 100 for Cartons
  unitPriceLkr: number;
  discountPercent: number;
  imageDataUrl?: string;
  optional?: boolean;
  selected?: boolean;
  packageTier?: PackageTierName;
}

export type VoiceMemoTargetType = 'line_item' | 'customer_request';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
  entryType?: 'system' | 'voice_memo';
  voiceTargetType?: VoiceMemoTargetType;
  voiceTargetId?: string;
  voiceTargetLabel?: string;
  voiceTargetSku?: string;
  voiceTranscript?: string;
  voiceSummary?: string;
  voiceDurationSec?: number;
  voiceActionItems?: string[];
  voiceModelUsed?: string;
}

export interface SignatureConfig {
  mode: 'none' | 'drawn' | 'uploaded' | 'both';
  drawnDataUrl: string;
  uploadedDataUrl: string;
  signerName: string;
  signerTitle: string;
  transform: ElementTransform;
}

export type DocumentSubtype = 'standard' | 'tax_invoice' | 'proforma_invoice' | 'delivery_note';

export interface ClientApprovalRecord {
  approved: true;
  signerName: string;
  signerTitle: string;
  signatureDataUrl: string;
  approvedAt: string;
  selectedPackageTier?: PackageTierName;
  selectedOptionalItemIds?: string[];
  lockedGrandTotal?: number;
  lockedGrandTotalLkr?: number;
}

export interface QuotationRevision {
  revisionNumber: number;
  savedAt: string;
  grandTotal: number;
  grandTotalLkr: number;
  currency: CurrencyCode;
  lineItems: QuotationLineItem[];
  taxRatePercent: number;
  vatEnabled: boolean;
  freightChargeLkr: number;
  globalDiscountPercent: number;
  notes?: string;
  paymentTerms?: string;
  validUntil?: string;
  summaryNote?: string;
}

export type WorkspaceAuditActionType =
  | 'user_approved'
  | 'user_declined'
  | 'user_blocked'
  | 'user_unblocked'
  | 'user_role_updated'
  | 'user_removed'
  | 'quotation_deleted'
  | 'quotation_converted'
  | 'client_quote_accepted'
  | 'audit_log_reset';

export type AuditLogResetPreset =
  | '7_days'
  | '14_days'
  | '30_days'
  | '60_days'
  | '90_days'
  | '180_days'
  | '365_days'
  | 'custom'
  | 'never';

export type AuditLogResetMode = 'full_cycle_reset' | 'rolling_expiry';

export interface AuditLogRetentionPolicy {
  id: 'audit_log_retention';
  autoResetEnabled: boolean;
  preset: AuditLogResetPreset;
  retentionDays: number;
  resetMode: AuditLogResetMode;
  lastResetAt: string;
  updatedBy: string;
  updatedAt: string;
}

export interface WorkspaceAuditLogEntry {
  id: string;
  action: WorkspaceAuditActionType;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  targetId: string;
  targetLabel: string;
  details: string;
  createdAt: string;
}

export interface QuotationPayload {
  title: string;
  issueDate: string;
  validUntil: string;
  customerName: string;
  customerContact: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  customerTaxNumber: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyTaxNumber: string;
  lineItems: QuotationLineItem[];
  selectedPackageTier?: PackageTierName;
  taxRatePercent: number;
  vatEnabled: boolean;
  freightChargeLkr: number;
  globalDiscountPercent: number;
  notes: string;
  paymentTerms: string;
  footerDisclaimer: string;
  referencePoNumber?: string;
  deliveryLeadTime?: string;
  warrantyNote?: string;
  incoterms?: string;
  packingSpec?: string;
  preparedByName?: string;
  preparedByPhone?: string;
  documentMode?: DocumentMode;
  documentSubtype?: DocumentSubtype;
  invoiceNumber?: string;
  invoiceDueDate?: string;
  invoicePoNumber?: string;
  showPoNumberOnInvoice?: boolean;
  showDueDateOnInvoice?: boolean;
  savedQuotationNumber?: string;
  savedQuotationVatEnabled?: boolean;
  savedInvoiceVatEnabled?: boolean;
  noteSubject?: string;
  noteSalutation?: string;
  noteBody?: string;
  noteSignOff?: string;
  noteReference?: string;
  customFields?: Array<{ label: string; value: string }>;
  bankDetails?: BankDetailsConfig;
  signature: SignatureConfig;
  presetOverrides: Partial<PresetLayoutConfig>;
  auditLog: AuditLogEntry[];
}

export interface Quotation {
  id: string;
  ownerId: string;
  quoteNumber: string;
  status: QuotationStatus;
  currency: CurrencyCode;
  exchangeRate: number; // 1 LKR = exchangeRate * currency
  customerId?: string;
  presetId: string;
  publicShareId?: string;
  payload: QuotationPayload;
  grandTotal: number; // Computed total in chosen currency
  grandTotalLkr: number; // Computed total in LKR base
  revisionNumber?: number;
  revisions?: QuotationRevision[];
  clientApproval?: ClientApprovalRecord;
  convertedFromQuoteNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export type PublicActivityEventType =
  | 'page_view'
  | 'pdf_downloaded'
  | 'png_downloaded'
  | 'whatsapp_clicked'
  | 'email_clicked'
  | 'ai_question_asked'
  | 'tier_switched'
  | 'quote_signed';

export interface PublicActivityEvent {
  type: PublicActivityEventType;
  detail?: string;
  at: string;
  location: string;
  device: string;
  browser: string;
}

export interface PublicViewTelemetry {
  totalViews: number;
  lastViewedAt: string;
  lastLocation: string;
  lastDevice: string;
  recentEvents: PublicActivityEvent[];
}

export interface PublicQuoteSnapshot {
  shareId: string;
  ownerId: string;
  quoteNumber: string;
  quoteData: Quotation;
  presetData: TemplatePreset;
  verificationConfig: QrVerificationConfig;
  clientApproval?: ClientApprovalRecord;
  viewTelemetry?: PublicViewTelemetry;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExportOptions {
  format: 'pdf' | 'png' | 'jpg';
  paperSize: 'a4' | 'letter';
  includeProductThumbnails: boolean;
  highResScale: 1 | 2 | 3;
  showPageNumbers?: boolean;
  metadata?: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string;
  };
}

export interface NoteDraftPayload {
  recipientName?: string;
  recipientContact?: string;
  subject: string;
  salutation?: string;
  body: string;
  signOff?: string;
}

export interface ManualCustomerPayload {
  customerName: string;
  customerContact?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerTaxNumber?: string;
  saveToCrm?: boolean;
}

export interface CommercialTermsPayload {
  validUntil?: string;
  taxRatePercent?: number;
  vatEnabled?: boolean;
  globalDiscountPercent?: number;
  paymentTerms?: string;
  showBankDetails?: boolean;
}

export interface CrmClientPayload {
  id?: string;
  businessName?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  taxNumber?: string;
  notes?: string;
}

export interface CatalogItemPayload {
  id?: string;
  name?: string;
  sku?: string;
  category?: string;
  unitPrice?: number;
  unit?: string;
  weight?: string;
  material?: string;
  stockLevel?: number;
  reorderPoint?: number;
  description?: string;
}

export interface ReorderSectionPayload {
  sourceSection: string;
  targetSection?: string;
  position?: 'top' | 'bottom' | 'before' | 'after';
}

export interface ScrollPagePayload {
  direction: 'down' | 'up' | 'stop' | 'to_top' | 'to_bottom';
  speed?: 'slow' | 'normal';
}

export interface ShareEmailPayload {
  to?: string;
  subject?: string;
  message?: string;
  body?: string;
  sendDirectly?: boolean;
  quoteId?: string;
}

export interface ShareWhatsAppPayload {
  phone?: string;
  message?: string;
  openDirectly?: boolean;
  quoteId?: string;
}

export interface WebSearchCitation {
  title: string;
  url: string;
  domain?: string;
  isYouTube?: boolean;
}

export interface UserPointerContext {
  type: 'quotation' | 'quote' | 'crm' | 'catalog' | 'target' | 'button' | 'section';
  id?: string;
  label: string;
  dwellMs?: number;
  gesture?: 'hover' | 'dwell' | 'circle' | 'wiggle';
}

export type CursorActionType =
  | 'navigate'
  | 'switch_workspace_mode'
  | 'select_crm'
  | 'set_manual_customer'
  | 'set_note_salutation'
  | 'set_note_subject'
  | 'set_note_body'
  | 'set_note_signoff'
  | 'add_item'
  | 'remove_item'
  | 'toggle_item_prices'
  | 'set_commercial_terms'
  | 'set_preset'
  | 'toggle_theme'
  | 'save_quote'
  | 'open_export'
  | 'open_qr'
  | 'publish_qr_link'
  | 'create_formatted_note'
  | 'apply_note_draft'
  | 'new_quotation'
  | 'new_invoice'
  | 'click_ui_element'
  | 'toggle_drag_position_mode'
  | 'reorder_a4_section'
  | 'scroll_page'
  | 'create_crm_client'
  | 'update_crm_client'
  | 'create_catalog_item'
  | 'update_catalog_item'
  | 'open_saved_document'
  | 'delete_saved_document'
  | 'send_document_email'
  | 'share_document_whatsapp'
  | 'search_web'
  | 'set_ai_voice';

export interface CursorAction {
  type: CursorActionType;
  targetId?: string;
  label: string;
  quantity?: number;
  value?: string;
  append?: boolean;
  fresh?: boolean;
  enabled?: boolean;
  uiLabel?: string;
  documentMode?: DocumentMode;
  showPrices?: boolean;
  discountPercent?: number;
  unitPriceLkr?: number;
  customerData?: ManualCustomerPayload;
  commercialTerms?: CommercialTermsPayload;
  noteDraft?: NoteDraftPayload;
  crmClientData?: CrmClientPayload;
  crmData?: CrmClientPayload;
  catalogItemData?: CatalogItemPayload;
  catalogData?: CatalogItemPayload;
  sectionMove?: ReorderSectionPayload;
  reorderSection?: ReorderSectionPayload;
  scrollConfig?: ScrollPagePayload;
  direction?: ScrollPagePayload['direction'];
  speed?: ScrollPagePayload['speed'];
  emailData?: ShareEmailPayload;
  emailShare?: ShareEmailPayload;
  whatsappData?: ShareWhatsAppPayload;
  whatsappShare?: ShareWhatsAppPayload;
  searchQuery?: string;
  voiceName?: string;
  voiceGender?: 'male' | 'female';
}
