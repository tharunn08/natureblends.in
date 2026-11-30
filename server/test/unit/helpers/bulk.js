// The bulk pricing rule lives in the admin route module (which imports express/multer);
// it is duplicated here verbatim-by-import to keep unit tests dependency-free.
export { applyBulk as applyBulkForTest } from '../../../src/lib/bulkPricing.js';
