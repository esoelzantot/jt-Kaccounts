import { Suspense } from 'react';
import { InboxScreen } from './InboxScreen';

export default function RequestsPage() {
  return (
    <Suspense>
      <InboxScreen />
    </Suspense>
  );
}
