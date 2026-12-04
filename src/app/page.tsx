import '@/components/landing/landing.css';
import { CallToAction } from '@/components/landing/call-to-action';
import { Features } from '@/components/landing/features';
import { Footer } from '@/components/landing/footer';
import { Hero } from '@/components/landing/hero';
import { HowItWorks } from '@/components/landing/how-it-works';
import { LandingNav } from '@/components/landing/landing-nav';
import { FlowStrip } from '@/components/landing/flow-strip';

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#0F1633] text-slate-100">
      <LandingNav />
      <Hero />
      <FlowStrip />
      <HowItWorks />
      <Features />
      <CallToAction />
      <Footer />
    </main>
  );
}
