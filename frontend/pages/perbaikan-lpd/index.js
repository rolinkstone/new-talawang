// pages/perbaikan-lpd/index.js
import React from 'react';
import { getSession, useSession } from 'next-auth/react';
import DashboardLayout from '../../components/DashboardLayout';
import PerbaikanLpdContainer from '../../components/perbaikanLpd/Container';
import { requireRole, sessionForClient } from '../../utils/roleChecks';

export default function PerbaikanLpdPage() {
  const { data: session } = useSession();

  return (
    <DashboardLayout>
      <PerbaikanLpdContainer session={session} />
    </DashboardLayout>
  );
}

// Server-side protection (role-based): fitur perbaikan LPD hanya untuk Admin.
export async function getServerSideProps(context) {
  const session = await getSession(context);

  const guard = requireRole(session, ['admin']);
  if (guard) return guard;

  return {
    props: { session: sessionForClient(session) },
  };
}
