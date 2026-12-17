import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isClosedDatabaseConnection } from '../src/lib/databaseConnection';

describe('isClosedDatabaseConnection', () => {
  it('recognizes a closed Postgres connection', () => {
    assert.equal(isClosedDatabaseConnection({ code: 'P1017', message: 'closed' }), true);
    assert.equal(
      isClosedDatabaseConnection({
        message: 'Invalid `prisma.employee.findUnique()` invocation:\n\nServer has closed the connection.',
      }),
      true
    );
    assert.equal(
      isClosedDatabaseConnection({ message: 'terminating connection due to administrator command' }),
      true
    );
  });

  it('leaves ordinary failures alone', () => {
    assert.equal(isClosedDatabaseConnection(new Error('Invalid email or password')), false);
    assert.equal(isClosedDatabaseConnection({ code: 'P2002', message: 'Unique constraint failed' }), false);
    assert.equal(isClosedDatabaseConnection(null), false);
  });
});
