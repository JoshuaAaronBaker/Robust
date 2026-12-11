import { Image } from '@react-pdf/renderer';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Read the same artwork used by the app. Embed bytes rather than fetching the
// local web server so downloads and emailed PDFs also work in standalone builds.
const logo = readFileSync(path.join(process.cwd(), 'public/branding/rave-logo.png'));

export function PdfBrand() {
  // React-PDF Image is a document primitive, not an HTML image.
  // eslint-disable-next-line jsx-a11y/alt-text
  return <Image src={{ data: logo, format: 'png' }} style={{ width: 200, height: 200 * 228 / 860 }} />;
}
