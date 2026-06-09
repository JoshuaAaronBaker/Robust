export default function ForbiddenPage() {
  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-gray-900">403</h1>
        <p className="mt-2 text-gray-500">You don&apos;t have permission to access this page.</p>
        <a href="/" className="mt-4 inline-block text-blue-600 hover:underline">
          Go home
        </a>
      </div>
    </main>
  );
}
