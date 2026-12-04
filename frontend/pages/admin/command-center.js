// Keep the legacy Admin Command Center URL working.
export async function getServerSideProps() {
  return {
    redirect: {
      destination: '/admin/dashboard',
      permanent: false
    }
  };
}

export default function AdminCommandCenterRedirect() {
  return null;
}
