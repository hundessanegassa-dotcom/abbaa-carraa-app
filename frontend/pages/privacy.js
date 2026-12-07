import Head from 'next/head';
import Link from 'next/link';
import BackButton from '../components/BackButton';

const Section = ({ title, children }) => (
  <section>
    <h2 className="mb-3 text-xl font-bold text-slate-900">{title}</h2>
    <div className="space-y-3 text-sm leading-7 text-slate-700">{children}</div>
  </section>
);

export default function Privacy() {
  return (
    <>
      <Head><title>Privacy Policy | Abbaa Carraa Ethiopia</title><meta name="description" content="Privacy notice for Abbaa Carraa Ethiopia users, participants, creators, and shop owners." /></Head>
      <main className="min-h-screen bg-slate-50 py-10">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-4"><BackButton /></div>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Personal information</p>
            <h1 className="mt-2 text-3xl font-bold text-slate-950 md:text-4xl">Privacy Policy</h1>
            <p className="mt-2 text-sm text-slate-500">Final privacy notice · Version 2.0</p>
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Published privacy notice.</strong> This notice explains how information is used to operate accounts, support participation, verify payments, provide customer support, and protect platform integrity. Material changes to these practices will be reflected in an updated notice.
            </div>
            <div className="mt-8 space-y-8">
              <Section title="1. Who this policy covers">
                <p>This policy is intended to cover users of Regular Pools, City VIP, Merkato VIP, and Independent Shops, including participants, pool creators, agents, vendors, organizations, and shop owners.</p>
              </Section>
              <Section title="2. Information that may be collected">
                <ul className="list-disc space-y-1 pl-6">
                  <li>Account and profile details such as name, email address, phone number, and profile information.</li>
                  <li>Participation records, selected seats, ticket identifiers, payment status, contribution amounts, and relevant timestamps.</li>
                  <li>Bank-transfer payment screenshots and related verification notes submitted through the platform.</li>
                  <li>Shop, creator, agent, vendor, and organization application information, including documents submitted for review.</li>
                  <li>Support messages, complaints, evidence, investigation notes, and communications.</li>
                  <li>Technical and usage information needed to operate, secure, and improve the service.</li>
                </ul>
                <p>The platform should not collect more information than is reasonably necessary for the stated purpose.</p>
              </Section>
              <Section title="3. How information is used">
                <p>Information may be used to create and secure accounts, manage program participation, reserve seats, verify payments, issue tickets, administer draws, communicate prize outcomes, review creator and shop applications, prevent fraud, investigate complaints, provide support, and meet applicable legal obligations.</p>
              </Section>
              <Section title="4. Payment information">
                <p>For bank transfers, users upload a screenshot so an authorized administrator can verify the payment. The platform should restrict access to payment evidence to personnel who need it for verification, support, audit, or legal compliance. Telebirr and bank-transfer workflows must be described accurately; unsupported payment gateways must not be named.</p>
              </Section>
              <Section title="5. Sharing and service providers">
                <p>Information may be processed by hosting, database, authentication, communication, storage, and security providers used to operate the service. Information may also be disclosed where required by applicable law or necessary to investigate fraud, protect users, or enforce platform rules.</p>
                <p>The platform should not sell personal information. Any sharing with a creator, shop owner, or other operator must be limited to what is necessary for the disclosed purpose and must not expose private payment evidence or confidential complaint identity without authorization.</p>
              </Section>
              <Section title="6. Security and access">
                <p>The platform uses technical and organizational safeguards intended to protect account information, payment evidence, and participant records. Access should be role-based and logged for sensitive information. No online system can guarantee absolute security, so users should protect their credentials and report suspected unauthorized access.</p>
              </Section>
              <Section title="7. Retention and user rights">
                <p>Personal information should be retained only for as long as needed for the purpose for which it was collected, subject to applicable legal, financial, dispute-resolution, and recordkeeping obligations. Exact retention periods must be confirmed and published after a legal and technical review.</p>
                <p>Users may contact support to ask about access, correction, or other rights available under applicable Ethiopian data-protection law. Requests must be verified before account or personal data is disclosed or changed.</p>
              </Section>
              <Section title="8. Confidential complaints">
                <p>Complaint identity and evidence should be restricted to authorized investigators. A reported shop owner or creator should not automatically receive the complainant's identity. Access to confidential complaint information should be logged and reviewed.</p>
              </Section>
              <Section title="9. Children and eligibility">
                <p>Eligibility and any requirements relating to minors must be clearly stated in registration and program terms and reviewed for compliance with applicable law. The platform should not knowingly collect children's personal information outside a lawful and approved process.</p>
              </Section>
              <Section title="10. Contact and legal references">
                <p>For privacy questions, contact <Link className="font-semibold text-emerald-700 underline" href="/contact">Support</Link>. This notice is subject to Ethiopia’s Personal Data Protection Proclamation No. 1321/2024 and other applicable data protection requirements. Users may contact support with questions about their information.</p>
              </Section>
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
