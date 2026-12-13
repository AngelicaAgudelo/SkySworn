import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetFakeSockets } from './fakeSocket';

// No test opens a real connection: every socket is a FakeSocket.
vi.mock('socket.io-client', () => import('./fakeSocket'));

afterEach(() => {
  cleanup();
  resetFakeSockets();
});
