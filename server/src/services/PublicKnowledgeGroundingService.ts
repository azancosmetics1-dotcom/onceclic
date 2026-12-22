/**
 * ONCEClic Public Knowledge Grounding Service
 * Provides comprehensive, verified grounding for Google Gemini AI on all public pages,
 * features, pricing, policies, integrations, and booking workflows.
 */

export interface PublicKnowledgeItem {
  category: string;
  topic: string;
  url: string;
  summary: string;
  keyPoints: string[];
}

export class PublicKnowledgeGroundingService {
  private static publicKnowledge: PublicKnowledgeItem[] = [
    {
      category: 'Overview & Platform',
      topic: 'What is ONCEClic?',
      url: 'https://onceclic.com',
      summary:
        'ONCEClic is an AI Receptionist platform designed for small businesses (clinics, salons, restaurants, and professional service providers) to automate website customer communication, inquiry answering, and appointment bookings 24/7.',
      keyPoints: [
        'Works on your website via the Website AI Voice Receptionist (Deepgram Flux STT + ONCEClic LLM + Deepgram Aura TTS) and embeddable Website Live Chat Widget.',
        'Checks native business calendar availability (and optional two-way Google Calendar sync) to prevent double-booking.',
        'Easy 1-line script website embed or standalone direct hosted chat and booking links.',
        'Seamless human handoff and instant business owner email notifications for bookings and unbooked 7-minute voice leads.',
      ],
    },
    {
      category: 'Pricing & Plans',
      topic: 'ONCEClic Unified Plans (Free, Starter, Pro, Business)',
      url: 'https://onceclic.com/pricing',
      summary:
        'ONCEClic is one unified platform combining the AI Website Builder and AI Receptionist across four monthly plans: Free ($0/month), Starter ($19/month, 199 voice minutes), Pro ($49/month, 399 voice minutes), and Business ($99/month, 699 voice minutes).',
      keyPoints: [
        'Free Plan: $0 USD / month (permanent monthly plan) — 1 AI-powered website, 3 pages, 30 AI generations/month, free *.onceclic.com subdomain, 25 MB storage, and AI Receptionist chat & lead capture.',
        'Starter Plan: $19 USD / month — 2 websites, 10 pages/site, 1 custom domain, 199 AI voice minutes/month, Website AI Voice & Chat Receptionist, Native & Google Calendar booking, and branding removal.',
        'Pro Plan: $49 USD / month — 5 websites, 20 pages/site, 5 custom domains, 399 AI voice minutes/month, Google Calendar sync, website analytics, advanced SEO, and priority support.',
        'Business Plan: $99 USD / month — 15 websites, 50 pages/site, 15 custom domains, 699 AI voice minutes/month, 2 GB storage, advanced analytics & SEO, and dedicated priority support.',
        'Maximum individual voice session duration: 7 minutes (420 seconds).',
        'Merchant of Record: Creem processes paid subscription payments securely.',
        'Cancel anytime directly from the billing dashboard with access continuing until the end of your paid cycle.',
      ],
    },
    {
      category: 'Integrations & Channels',
      topic: 'Supported & Upcoming Channels',
      url: 'https://onceclic.com/about',
      summary:
        'ONCEClic currently powers 24/7 website browser voice, website live chat, native calendar scheduling, and optional Google Calendar sync, with additional channels coming soon.',
      keyPoints: [
        'Website AI Voice & Live Chat Widget (Active): Embeddable responsive widget with Deepgram voice + grounded knowledge base answers and appointment booking.',
        'Native Calendar & Google Calendar (Active): Built-in availability, business hours, conflict prevention, and optional two-way Google Calendar sync.',
        'Coming Soon Channels: Dedicated PSTN phone numbers, Business Email/Gmail answering, Instagram DMs, Facebook Messenger, and WhatsApp are marked Coming Soon.',
      ],
    },
    {
      category: 'Appointment & Table Booking',
      topic: 'Real-Time Booking & Reservation Engine',
      url: 'https://onceclic.com/book',
      summary:
        'Customers can book appointments or reserve tables directly through conversational AI or the public booking page.',
      keyPoints: [
        'Real-time double-booking prevention engine backed by PostgreSQL advisory locks.',
        'Industry-tailored workflows: Clinic (consultations & services), Salon (services & staff), Restaurant (party size & seating).',
        'Automatic customer confirmation emails and instant business owner email notifications via Resend.',
      ],
    },
    {
      category: 'Billing & Merchant of Record',
      topic: 'Creem Billing & Security',
      url: 'https://onceclic.com/terms',
      summary:
        'Creem acts as Merchant of Record for paid subscription transactions, managing tax compliance, global invoicing, and checkout security.',
      keyPoints: [
        'All paid checkouts are securely hosted and verified via Creem.',
        'Customer portal allows customers to manage payment methods or download invoices anytime.',
      ],
    },
    {
      category: 'Refund Policy',
      topic: '14-Day Refund Guarantee',
      url: 'https://onceclic.com/refund',
      summary:
        'ONCEClic provides a clear refund policy for paid subscriptions processed through Creem.',
      keyPoints: [
        'Eligibility under our published Refund Policy (e.g. unresolved technical defects or accidental duplicate billing).',
        'Refund requests can be submitted to support@onceclic.com or managed via Creem billing support.',
      ],
    },
    {
      category: 'Privacy & Security',
      topic: 'Data Privacy & Tenant Isolation',
      url: 'https://onceclic.com/privacy',
      summary:
        'ONCEClic enforces strict multi-tenant isolation, enterprise encryption, and zero cross-tenant data sharing.',
      keyPoints: [
        'Tenant data is strictly isolated and never mixed between different business accounts.',
        'OAuth tokens and credentials are encrypted at rest using AES-256-GCM.',
        'Strict anti-prompt injection and data grounding guardrails protect business data.',
      ],
    },
    {
      category: 'Support & Contact',
      topic: 'Customer Support & Help Desk',
      url: 'https://onceclic.com/contact',
      summary:
        'ONCEClic customer support is available to assist business owners with onboarding, integrations, and billing inquiries.',
      keyPoints: [
        'Official Support Email: support@onceclic.com',
        'Support response time: within 24 hours on business days.',
        'Self-service Knowledge Base and documentation available in the dashboard.',
      ],
    },
  ];

  /**
   * Retrieve all public knowledge items.
   */
  static getAllKnowledge(): PublicKnowledgeItem[] {
    return this.publicKnowledge;
  }

  /**
   * Format comprehensive public knowledge grounding for AI prompt injection.
   */
  static getGroundingContext(userQuery: string = ''): string {
    const q = userQuery.toLowerCase();
    const isOnceclicQuery =
      q.includes('onceclic') ||
      q.includes('price') ||
      q.includes('pricing') ||
      q.includes('trial') ||
      q.includes('free') ||
      q.includes('paddle') ||
      q.includes('refund') ||
      q.includes('cancel') ||
      q.includes('support') ||
      q.includes('about') ||
      q.includes('features') ||
      q.includes('what is') ||
      q.includes('how does');

    const items = this.publicKnowledge;

    const formatted = items
      .map(
        (item) => `[ONCEClic Public Knowledge: ${item.topic} | URL: ${item.url}]
Summary: ${item.summary}
Key Facts:
${item.keyPoints.map((p) => `- ${p}`).join('\n')}`
      )
      .join('\n\n');

    return `VERIFIED ONCECLIC PUBLIC PLATFORM & PAGE KNOWLEDGE:
${formatted}`;
  }
}
