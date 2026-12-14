import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { useStickyBottomClearance } from './useStickyBottomClearance';

let resize: (() => void) | undefined;

class FakeResizeObserver {
  constructor(callback: () => void) {
    resize = callback;
  }
  observe() {}
  disconnect() {
    resize = undefined;
  }
}

function Bar({ bottom, mounted = true }: { bottom: string; mounted?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useStickyBottomClearance(ref, mounted);
  return <div ref={ref} style={{ position: 'sticky', bottom }} />;
}

const padding = () => document.documentElement.style.scrollPaddingBottom;

function setHeight(px: number) {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(px);
}

beforeEach(() => vi.stubGlobal('ResizeObserver', FakeResizeObserver));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useStickyBottomClearance', () => {
  it('reserves the height of a bar pinned to the bottom and follows its resizes', () => {
    setHeight(240);
    render(<Bar bottom="0px" />);
    expect(padding()).toBe('240px');

    setHeight(180);
    act(() => resize?.());
    expect(padding()).toBe('180px');
  });

  it('reserves nothing when the bar is not pinned to the bottom (a sidebar on wide screens)', () => {
    setHeight(240);
    render(<Bar bottom="auto" />);
    expect(padding()).toBe('');
  });

  it('gives the space back when the view leaves, so other pages are not affected', () => {
    setHeight(240);
    const { unmount } = render(<Bar bottom="0px" />);
    unmount();
    expect(padding()).toBe('');
    expect(resize).toBeUndefined();
  });

  it('waits until the bar is mounted', () => {
    setHeight(240);
    const { rerender } = render(<Bar bottom="0px" mounted={false} />);
    expect(padding()).toBe('');

    rerender(<Bar bottom="0px" mounted />);
    expect(padding()).toBe('240px');
  });
});
