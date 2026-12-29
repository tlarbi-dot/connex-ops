import type { Metadata, Viewport } from 'next';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './globals.css';

export const metadata: Metadata = { title: { default: 'CONNEX Operations', template: '%s · CONNEX Operations' } };
/** The bar of a phone browser takes the navy of the menu. */
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#17365d' }, { media: '(prefers-color-scheme: dark)', color: '#142c4b' }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
