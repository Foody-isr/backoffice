import Link from 'next/link';
import AIUsage from '@/components/AIUsage';
import AIProviderSettings from '@/components/AIProviderSettings';

/** Configure the platform account used for restaurant ordering demos. */
export default function AIProvidersPage() {
  return <div className="space-y-5">
    <div><h1 className="text-2xl font-bold text-gray-900">AI providers</h1>
      <p className="mt-2 text-sm text-gray-600">Manage each restaurant’s demo access and personal keys under <Link href="/dashboard/restaurants" className="font-medium text-brand-700 underline">Restaurants</Link> → AI account.</p></div>
    <Link className="btn-secondary inline-flex items-center" href="/dashboard/ai-providers/pricing">AI pricing and included tokens</Link>
    <AIUsage />
    <AIProviderSettings />
  </div>;
}
