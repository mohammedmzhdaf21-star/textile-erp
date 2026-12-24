import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aggregateFamilyStock, buildInventoryLabelHtml, parseInventoryItemId } from '../frontend/src/lib/inventoryCodes';
import { DEFAULT_QR_LABEL_FRAME, normalizeQrLabelFrame } from '../frontend/src/lib/qrLabelFrame';

describe('inventory design search', () => {
  it('reads the design letters from a scanned id and leaves old ids without a design', () => {
    const designed = parseInventoryItemId('B001-003-A-55000-BLAR');
    assert.equal(designed.familyCode, 3);
    assert.equal(designed.designCode, 'a');
    assert.equal(designed.colorCode, 'BLA');
    assert.equal(designed.type, 'ROLL');

    const plain = parseInventoryItemId('B001-001-3500-REDP0225');
    assert.equal(plain.designCode, '');
    assert.equal(plain.familyCode, 1);
    assert.equal(plain.subCode, 3500);
    assert.equal(plain.type, 'PIECE');
  });

  it('keeps stock on the scanned design', () => {
    const items = [
      {
        id: 'B001-003-A-55000-BLAR',
        branchId: 'B001',
        code: 3,
        designCode: 'a',
        colorId: 'black',
        type: 'ROLL' as const,
        meters: 100,
      },
      {
        id: 'B002-003-A-55000-BLAR',
        branchId: 'B002',
        code: 3,
        designCode: 'A',
        colorId: 'black',
        type: 'ROLL' as const,
        meters: 55,
      },
      {
        id: 'B001-003-B-55000-BLAR',
        branchId: 'B001',
        code: 3,
        designCode: 'b',
        colorId: 'black',
        type: 'ROLL' as const,
        meters: 100,
      },
    ];

    const designA = aggregateFamilyStock(items, 3, 'black', 'a');
    const branchA = designA.find((row) => row.branchId === 'B001');
    const branchB = designA.find((row) => row.branchId === 'B002');
    assert.equal(branchA?.rollMeters, 100);
    assert.equal(branchB?.rollMeters, 55);
    assert.equal(designA.reduce((sum, row) => sum + row.rollMeters, 0), 155);

    const designB = aggregateFamilyStock(items, 3, 'black', 'b');
    assert.equal(designB.find((row) => row.branchId === 'B001')?.rollMeters, 100);
    assert.equal(designB.find((row) => row.branchId === 'B002')?.rollMeters, 0);
  });

  it('prints only the QR image and the item code', () => {
    const html = buildInventoryLabelHtml(
      'B001-003-A-55000-BLAR',
      'data:image/png;base64,abc'
    );
    assert.match(html, /<img src="data:image\/png;base64,abc"/);
    assert.match(html, /B001-003-A-55000-BLAR/);
    assert.match(html, /@page \{ size: 80mm 90mm; margin: 0; \}/);
    assert.match(html, /justify-content: center;/);
    assert.match(html, /align-items: center;/);
    assert.match(html, /\.sticker \{[\s\S]*width: 80mm; height: 90mm; padding: 0mm;/);
    assert.match(html, /width: 70mm; height: 70mm;/);
    assert.match(html, /font-size: 6mm;/);
    assert.match(html, /transform: translate\(0.4mm, 0.7mm\);/);

    const edited = buildInventoryLabelHtml(
      'B001-003-A-55000-BLAR',
      'data:image/png;base64,abc',
      { ...DEFAULT_QR_LABEL_FRAME, widthMm: 38, heightMm: 42, qrSizeMm: 28, offsetXMm: 1.5 }
    );
    assert.match(edited, /@page \{ size: 38mm 42mm; margin: 0; \}/);
    assert.match(edited, /\.sticker \{[\s\S]*width: 38mm; height: 42mm; padding: 0mm;/);
    assert.match(edited, /width: 28mm; height: 28mm;/);
    assert.match(edited, /transform: translate\(1.5mm, 0.7mm\);/);
    assert.equal(html.includes('window.open'), false);
    assert.equal(html.includes('A4'), false);
    assert.equal(html.includes('Family'), false);
    assert.equal(html.includes('Color'), false);
    assert.equal(html.includes('IQD'), false);
    assert.equal(html.includes('class="row"'), false);

    const tall = normalizeQrLabelFrame({ ...DEFAULT_QR_LABEL_FRAME, heightMm: 100 });
    assert.equal(tall.heightMm, 100);
    const tallHtml = buildInventoryLabelHtml(
      'B001-003-A-55000-BLAR',
      'data:image/png;base64,abc',
      tall
    );
    assert.match(tallHtml, /@page \{ size: 80mm 100mm; margin: 0; \}/);
    assert.match(tallHtml, /\.sticker \{[\s\S]*width: 80mm; height: 100mm; padding: 0mm;/);
  });
});
