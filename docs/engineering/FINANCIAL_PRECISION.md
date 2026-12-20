# Financial Precision and Rounding Specification

## Monetary Representation

- **Currency**: Indian Rupee (INR, `₹`).
- **Database Storage**: Monetary values (`tenders.value`, `boq_items.rate`, `quotation_items.rate`, `projects.budget`, `projects.estimated`, `projects.actual`) and quantities (`boq_items.quantity`, `quotation_items.quantity`) use MySQL `DECIMAL(18,2)`. Percentages (`projects.progress`, `rates.*`) use `DECIMAL(18,2)` or validated finite numeric ranges `0..100` up to 2 decimal places.
- **Application Arithmetic (`shared/domain.js`)**: Financial totals are computed in exact integer minor units (`1 INR = 100 paise`) using `BigInt` scaled decimal parsing (`parseDecimal`) and explicit half-up rounding (`roundToPaise`). This eliminates binary IEEE-754 floating-point drift (for example, `round(1.005)` produces `1.01`, not `1`).

## Calculation Order and Rounding Rules

All BOQ estimates, quotation totals, CSV/JSON exports, and analytical financial summaries use [`totals`](../../shared/domain.js) and [`lineAmount`](../../shared/domain.js):

1. **Line Amount**: `round_half_up(quantity * rate, 2)`
2. **BOQ Subtotal**: `sum(line_amounts)`
3. **Overhead**: `round_half_up(subtotal * overhead_percent / 100, 2)`
4. **Contingency**: `round_half_up(subtotal * contingency_percent / 100, 2)`
5. **Profit Allowance**: `round_half_up((subtotal + overhead + contingency) * profit_percent / 100, 2)`
6. **Pre-Tax Net**: `subtotal + overhead + contingency + profit`
7. **Tax**: `round_half_up(net * tax_percent / 100, 2)`
8. **Final Total**: `net + tax`

## Scope and Honest Labeling

- `tender.value` represents the recorded **estimated tender value** or **awarded contract value** (when `status = 'Won'`). It is never reported as realized accounting revenue.
- Profit margins are not reported unless explicit cost and revenue inputs exist.
- `totals()` computes quoted/estimated project amounts based on BOQ items and configured allowances (`overhead`, `contingency`, `profit`, `tax`).
