import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCursorActionToQuotation,
  buildCatalogItemInput,
  buildCrmCustomerInput,
  reorderA4SectionOrder,
  resolveA4SectionId,
} from './cursorActionReducer.ts';
import type {
  CatalogItem,
  CursorAction,
  Customer,
  Quotation,
  TemplatePreset,
} from '../types.ts';

function makeBaseQuotation(): Quotation {
  const now = '2026-12-18T06:00:00.000Z';
  return {
    id: 'q_test_1',
    ownerId: 'uid_1',
    quoteNumber: 'WE-2026-0001',
    status: 'Draft',
    currency: 'LKR',
    exchangeRate: 1,
    presetId: 'preset_official',
    grandTotal: 0,
    grandTotalLkr: 0,
    createdAt: now,
    updatedAt: now,
    payload: {
      title: 'QUOTATION',
      issueDate: '2026-12-18',
      validUntil: '2027-01-17',
      customerName: '',
      customerContact: '',
      customerEmail: '',
      customerPhone: '',
      customerAddress: '',
      customerTaxNumber: '',
      companyName: 'Wings Enterprises',
      companyAddress: 'Colombo, Sri Lanka',
      companyPhone: '+94 76 319 2778',
      companyEmail: 'sales@wings.lk',
      companyTaxNumber: 'VAT-100200300',
      lineItems: [],
      taxRatePercent: 18,
      vatEnabled: false,
      freightChargeLkr: 0,
      globalDiscountPercent: 0,
      notes: '',
      paymentTerms: '50% advance, 50% on delivery',
      footerDisclaimer: '',
      documentMode: 'quotation',
      signature: {
        mode: 'none',
        drawnDataUrl: '',
        uploadedDataUrl: '',
        signerName: '',
        signerTitle: '',
        transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      },
      presetOverrides: {},
      auditLog: [],
    },
  };
}

const sampleCustomers: Customer[] = [
  {
    id: 'cust_1',
    ownerId: 'uid_1',
    businessName: 'Apex Industrial Logistics (Pvt) Ltd',
    contactPerson: 'Nimal Perera',
    email: 'nimal@apex.lk',
    phone: '+94 77 123 4567',
    address: '45 Industrial Zone, Biyagama',
    taxNumber: 'VAT-99887766',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const sampleItems: CatalogItem[] = [
  {
    id: 'item_nitrile',
    ownerId: 'uid_1',
    name: 'Nitrile Examination Gloves',
    sku: 'WNG-NIT-100',
    category: 'Medical',
    unitPrice: 1200,
    unit: 'Box',
    weight: '4.5g',
    material: 'Nitrile',
    stockLevel: 500,
    reorderPoint: 100,
    description: 'Powder-free industrial grade',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'item_latex',
    ownerId: 'uid_1',
    name: 'Heavy Duty Latex Gloves',
    sku: 'WNG-LAT-200',
    category: 'Industrial',
    unitPrice: 850,
    unit: 'Pair',
    stockLevel: 300,
    reorderPoint: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const samplePresets: TemplatePreset[] = [
  {
    id: 'preset_official',
    ownerId: 'uid_1',
    name: 'Wings Official Letterhead',
    category: 'Official',
    tags: ['Official'],
    isOfficial: true,
    accentColor: '#0f172a',
    secondaryColor: '#0284c7',
    layoutStyle: 'official',
    config: {} as TemplatePreset['config'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'preset_exec',
    ownerId: 'uid_1',
    name: 'Executive Glass Pro',
    category: 'Corporate',
    tags: ['Formal'],
    accentColor: '#1e293b',
    secondaryColor: '#0369a1',
    layoutStyle: 'executive',
    config: {} as TemplatePreset['config'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('applyCursorActionToQuotation', () => {
  it('chains Official Note workflow actions without clobbering selected client, line items, salutation, or hidden price toggle', () => {
    const ctx = {
      customers: sampleCustomers,
      items: sampleItems,
      presets: samplePresets,
      nowIso: '2026-12-18T06:30:00.000Z',
    };

    const actions: CursorAction[] = [
      { type: 'switch_workspace_mode', documentMode: 'note', label: 'Switch to Official Note' },
      { type: 'select_crm', targetId: 'cust_1', label: 'Select Apex Logistics' },
      { type: 'set_note_salutation', value: 'Dear Madam,', label: 'Set salutation' },
      { type: 'set_note_subject', value: 'Revised Dispatch Schedule for December', label: 'Set subject' },
      {
        type: 'set_note_body',
        value: 'We are pleased to inform you that your scheduled consignment will dispatch on Monday at 9:00 AM.',
        label: 'Write formal English body',
      },
      { type: 'add_item', targetId: 'WNG-NIT-100', quantity: 50, label: 'Add 50 boxes Nitrile Gloves' },
      { type: 'toggle_item_prices', showPrices: false, label: 'Hide item prices' },
      {
        type: 'apply_note_draft',
        label: 'Polish final Note draft',
        noteDraft: {
          subject: 'Confirmed Dispatch Schedule – December Consignment',
          body: 'Please be advised that your December consignment of industrial safety gloves has been cleared for dispatch on Monday at 9:00 AM.',
        },
      },
    ];

    let state = makeBaseQuotation();
    for (const act of actions) {
      const res = applyCursorActionToQuotation(state, act, ctx);
      assert.equal(res.changed, true, `Action ${act.type} should mark changed=true`);
      state = res.nextQuotation;
    }

    assert.equal(state.payload.documentMode, 'note');
    assert.equal(state.customerId, 'cust_1');
    assert.equal(state.payload.customerName, 'Apex Industrial Logistics (Pvt) Ltd');
    assert.equal(state.payload.customerContact, 'Nimal Perera');
    assert.equal(state.payload.noteSalutation, 'Dear Madam,');
    assert.equal(state.payload.noteSubject, 'Confirmed Dispatch Schedule – December Consignment');
    assert.equal(
      state.payload.noteBody?.includes('cleared for dispatch on Monday at 9:00 AM'),
      true
    );
    assert.equal(state.payload.lineItems.length, 1);
    assert.equal(state.payload.lineItems[0].sku, 'WNG-NIT-100');
    assert.equal(state.payload.lineItems[0].quantity, 50);
    assert.equal(state.payload.presetOverrides.showItemUnitPrice, false);
    assert.equal(state.payload.presetOverrides.showItemLineTotal, false);
    assert.equal(state.payload.presetOverrides.showFinancialSummary, false);
  });

  it('supports manual recipient, note body append, item update/removal, preset change, and commercial terms recalculation', () => {
    const ctx = {
      customers: sampleCustomers,
      items: sampleItems,
      presets: samplePresets,
      nowIso: '2026-12-18T06:35:00.000Z',
    };

    let state = makeBaseQuotation();

    // 1. Manual customer
    state = applyCursorActionToQuotation(
      state,
      {
        type: 'set_manual_customer',
        label: 'Set new client',
        customerData: {
          customerName: 'Ceylon Rubber Exports',
          customerContact: 'Dilshan Silva',
          customerEmail: 'procurement@ceylonrubber.lk',
          customerPhone: '+94 11 222 3344',
          customerAddress: 'Colombo 03',
        },
      },
      ctx
    ).nextQuotation;
    assert.equal(state.customerId, undefined);
    assert.equal(state.payload.customerName, 'Ceylon Rubber Exports');
    assert.equal(state.payload.customerContact, 'Dilshan Silva');

    // 2. Add two items and update quantity + discount of first
    state = applyCursorActionToQuotation(
      state,
      { type: 'add_item', targetId: 'item_nitrile', quantity: 10, label: 'Add Nitrile' },
      ctx
    ).nextQuotation;
    state = applyCursorActionToQuotation(
      state,
      { type: 'add_item', targetId: 'item_latex', quantity: 20, label: 'Add Latex' },
      ctx
    ).nextQuotation;
    state = applyCursorActionToQuotation(
      state,
      {
        type: 'add_item',
        targetId: 'WNG-NIT-100',
        quantity: 100,
        discountPercent: 10,
        label: 'Update Nitrile to 100 @ 10% off',
      },
      ctx
    ).nextQuotation;

    assert.equal(state.payload.lineItems.length, 2);
    assert.equal(state.payload.lineItems[0].quantity, 100);
    assert.equal(state.payload.lineItems[0].discountPercent, 10);

    // 3. Remove second item
    state = applyCursorActionToQuotation(
      state,
      { type: 'remove_item', targetId: 'WNG-LAT-200', label: 'Remove Latex' },
      ctx
    ).nextQuotation;
    assert.equal(state.payload.lineItems.length, 1);
    // 100 * 1200 * 0.9 = 108,000 LKR (VAT still off)
    assert.equal(state.grandTotalLkr, 108000);

    // 4. Switch to Invoice mode non-destructively (keeps client & line item)
    state = applyCursorActionToQuotation(
      state,
      { type: 'switch_workspace_mode', documentMode: 'invoice', label: 'Switch to Invoice' },
      ctx
    ).nextQuotation;
    assert.equal(state.payload.documentMode, 'invoice');
    assert.equal(state.payload.title, 'COMMERCIAL INVOICE');
    assert.equal(state.payload.customerName, 'Ceylon Rubber Exports');
    assert.equal(state.payload.lineItems.length, 1);

    // 5. Commercial terms: enable 18% VAT, 5% global discount, bank details, payment terms, validUntil
    state = applyCursorActionToQuotation(
      state,
      {
        type: 'set_commercial_terms',
        label: 'Apply invoice terms',
        commercialTerms: {
          validUntil: '2027-02-01',
          vatEnabled: true,
          taxRatePercent: 18,
          globalDiscountPercent: 5,
          paymentTerms: 'Net 30 Days via Bank Transfer',
          showBankDetails: true,
        },
      },
      ctx
    ).nextQuotation;
    assert.equal(state.payload.validUntil, '2027-02-01');
    assert.equal(state.payload.vatEnabled, true);
    assert.equal(state.payload.taxRatePercent, 18);
    assert.equal(state.payload.globalDiscountPercent, 5);
    assert.equal(state.payload.paymentTerms, 'Net 30 Days via Bank Transfer');
    assert.equal(state.payload.presetOverrides.showBankDetails, true);
    // 108,000 * 0.95 = 102,600; + 18% VAT = 121,068
    assert.equal(Math.round(state.grandTotalLkr), 121068);

    // 6. Preset update
    state = applyCursorActionToQuotation(
      state,
      { type: 'set_preset', targetId: 'Executive Glass Pro', label: 'Apply Executive preset' },
      ctx
    ).nextQuotation;
    assert.equal(state.presetId, 'preset_exec');

    // 7. Note body append
    state = applyCursorActionToQuotation(
      state,
      { type: 'set_note_body', value: 'Paragraph one.', label: 'Write para 1' },
      ctx
    ).nextQuotation;
    state = applyCursorActionToQuotation(
      state,
      { type: 'set_note_body', value: 'Paragraph two.', append: true, label: 'Append para 2' },
      ctx
    ).nextQuotation;
    assert.equal(state.payload.noteBody, 'Paragraph one.\n\nParagraph two.');
  });

  it('reorders A4 layout sections cleanly via reorder_a4_section and resolveA4SectionId', () => {
    assert.equal(resolveA4SectionId('Company Header'), 'header');
    assert.equal(resolveA4SectionId('Client Details'), 'client');
    assert.equal(resolveA4SectionId('Bank Details'), 'bank');
    assert.equal(resolveA4SectionId('unknown section'), null);

    const directMove = reorderA4SectionOrder(undefined, {
      sourceSection: 'header',
      targetSection: 'client',
      position: 'after',
    });
    assert.equal(directMove.changed, true);
    assert.equal(directMove.nextOrder[0], 'client');
    assert.equal(directMove.nextOrder[1], 'header');

    const ctx = {
      customers: sampleCustomers,
      items: sampleItems,
      presets: samplePresets,
      nowIso: '2026-12-18T06:40:00.000Z',
    };
    const base = makeBaseQuotation();
    const res = applyCursorActionToQuotation(
      base,
      {
        type: 'reorder_a4_section',
        label: 'Move header below client',
        sectionMove: {
          sourceSection: 'header',
          targetSection: 'client',
          position: 'after',
        },
      },
      ctx
    );
    assert.equal(res.changed, true);
    assert.equal(res.nextQuotation.payload.presetOverrides.sectionOrder?.[0], 'client');
    assert.equal(res.nextQuotation.payload.presetOverrides.sectionOrder?.[1], 'header');

    const toTop = applyCursorActionToQuotation(
      res.nextQuotation,
      {
        type: 'reorder_a4_section',
        label: 'Move header back to top',
        sectionMove: { sourceSection: 'header', position: 'top' },
      },
      ctx
    );
    assert.equal(toTop.changed, true);
    assert.equal(toTop.nextQuotation.payload.presetOverrides.sectionOrder?.[0], 'header');
  });

  it('maps Physical Address strictly to Customer.address and normalizes Catalog item fields', () => {
    const newClient = buildCrmCustomerInput({
      businessName: '  Lanka Safety Distributors  ',
      contactPerson: '  Kasun Silva  ',
      email: 'kasun@lankasafety.lk',
      phone: '+94 77 555 0199',
      address: '  No. 88, Galle Road, Dehiwala  ',
      taxNumber: 'VAT-445566',
      notes: 'Preferred bulk buyer',
    });
    assert.equal(newClient.businessName, 'Lanka Safety Distributors');
    assert.equal(newClient.address, 'No. 88, Galle Road, Dehiwala');
    assert.equal(newClient.notes, 'Preferred bulk buyer');

    const updatedClient = buildCrmCustomerInput(
      { address: 'No. 12, Export Zone, Katunayake' },
      sampleCustomers[0]
    );
    assert.equal(updatedClient.businessName, sampleCustomers[0].businessName);
    assert.equal(updatedClient.address, 'No. 12, Export Zone, Katunayake');

    const newItem = buildCatalogItemInput({
      name: '  Acid-Resistant Neoprene Gloves  ',
      sku: 'WNG-NEO-300',
      category: 'Chemical Resistant',
      unitPrice: 1750,
      unit: 'Pair',
      stockLevel: 240,
      reorderPoint: 40,
    });
    assert.equal(newItem.name, 'Acid-Resistant Neoprene Gloves');
    assert.equal(newItem.sku, 'WNG-NEO-300');
    assert.equal(newItem.category, 'Chemical Resistant');
    assert.equal(newItem.unitPrice, 1750);
    assert.equal(newItem.unit, 'Pair');
    assert.equal(newItem.stockLevel, 240);
    assert.equal(newItem.reorderPoint, 40);
    assert.equal(newItem.deleted, false);
  });
});
