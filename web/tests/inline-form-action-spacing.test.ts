import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const jobDetailSource = readFileSync(resolve(testDirectory, '../src/JobDetail.tsx'), 'utf8');
const deliveryAssigneeSource = readFileSync(
  resolve(testDirectory, '../src/jobs/DeliveryAssigneeEditForm.tsx'),
  'utf8',
);
const generalTaskSource = readFileSync(
  resolve(testDirectory, '../src/jobs/GeneralTaskEditForm.tsx'),
  'utf8',
);
const salesMeetingSource = readFileSync(
  resolve(testDirectory, '../src/jobs/SalesMeetingEditForm.tsx'),
  'utf8',
);
const meetingDetailsSource = readFileSync(
  resolve(testDirectory, '../src/jobs/MeetingDetails.tsx'),
  'utf8',
);
const stylesSource = readFileSync(resolve(testDirectory, '../src/styles.css'), 'utf8');

describe('inline JobDetail form action spacing', () => {
  it('gives Product Delivery actual-time save a scoped action-spacing contract', () => {
    expect(jobDetailSource).toMatch(
      /<div className="review-buttons inline-form-actions">[\s\S]*Gerçekleşen teslim zamanını kaydet/,
    );
    expect(stylesSource).toMatch(
      /\.inline-form-actions\s*\{[^}]*margin-top:\s*1rem;/s,
    );
  });

  it('gives Product Delivery assignee edit a scoped action-spacing contract', () => {
    expect(deliveryAssigneeSource).toMatch(
      /<div className="review-buttons inline-form-actions review-buttons--dom-order">[\s\S]*Vazgeç[\s\S]*Değişiklikleri kaydet/,
    );
  });

  it('gives General Task edit a scoped action-spacing contract', () => {
    expect(generalTaskSource).toMatch(
      /<div className="review-buttons inline-form-actions review-buttons--dom-order">[\s\S]*Vazgeç[\s\S]*Değişiklikleri kaydet/,
    );
  });

  it('gives Sales Meeting edit a scoped action-spacing contract', () => {
    expect(salesMeetingSource).toMatch(
      /<div className="review-buttons inline-form-actions review-buttons--dom-order">[\s\S]*Vazgeç[\s\S]*Değişiklikleri kaydet/,
    );
  });

  it('gives Meeting result save a scoped action-spacing contract', () => {
    expect(meetingDetailsSource).toMatch(
      /<div className="form-actions meeting-result-actions">[\s\S]*Vazgeç[\s\S]*Görüşme sonucunu kaydet/,
    );
  });

  it('keeps opted-in edit footers in DOM and Tab order', () => {
    expect(stylesSource).toMatch(
      /\.review-buttons\.review-buttons--dom-order\s*>\s*button\s*\{[^}]*\border:\s*0;/s,
    );
  });

  it('keeps existing schedule spacing scoped instead of widening review-buttons globally', () => {
    expect(stylesSource).toMatch(
      /\.job-schedule-edit \.review-buttons\s*\{[^}]*margin-top:\s*1rem;/s,
    );
    expect(stylesSource).not.toMatch(
      /(?:^|\n)\.review-buttons\s*\{[^}]*margin-top:\s*1rem;/s,
    );
  });

  it('aligns R22.1 delivery actual-time helper with MeetingDetails row pattern and scoped mobile clearance', () => {
    expect(jobDetailSource).toMatch(
      /<div className="meeting-actual-at-row">[\s\S]*?<WheelDateTimeField[\s\S]*?ariaLabel="Gerçekleşen teslim zamanı"[\s\S]*?<button[\s\S]*?className="secondary-button compact-button"[\s\S]*?type="button"[\s\S]*?Şimdi[\s\S]*?<\/div>[\s\S]*?<div className="review-buttons inline-form-actions">\s*<button className="secondary-button" type="submit"/s,
    );
    expect(stylesSource).toMatch(
      /\.delivery-actual-time-form \.meeting-actual-at-row \.secondary-button\s*\{[^}]*min-height:\s*var\(--control-height\);/s,
    );
    expect(stylesSource).toMatch(
      /html:has\(\.authenticated-shell--mobile \.delivery-actual-time-form\)\s*\{[^}]*scroll-padding-bottom:/s,
    );
  });
});
