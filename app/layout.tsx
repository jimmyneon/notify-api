export const metadata = {
  title: 'Notify API',
  description: 'Central notification API for NF Hub',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <body>{children}</body>
    </html>
  );
}
