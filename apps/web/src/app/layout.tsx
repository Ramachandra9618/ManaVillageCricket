import type { Metadata, Viewport } from 'next';
import { Footer, TopBar } from '@/components/TopBar';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Mana Village Cricket', template: '%s · Mana Village Cricket' },
  description: 'Register your village, build your teams and players, and follow local cricket.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0d3520' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <TopBar />
          <main className="page">
            <div className="container">{children}</div>
          </main>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
