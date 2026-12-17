export function isClosedDatabaseConnection(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; message?: unknown };
  const code = typeof record.code === 'string' ? record.code : '';
  const message = typeof record.message === 'string' ? record.message : '';
  return (
    code === 'P1017' ||
    message.includes('Server has closed the connection') ||
    message.includes('E57P01') ||
    message.includes('terminating connection due to administrator command') ||
    message.includes('Connection terminated unexpectedly')
  );
}
