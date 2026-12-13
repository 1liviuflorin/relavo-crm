export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (<main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 p-5">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/brand/relavo-logo.png" alt="Relavo" className="brand-logo mx-auto h-14 w-auto" />{children}</main>);
}
