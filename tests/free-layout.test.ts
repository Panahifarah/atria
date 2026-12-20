import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepClear, positionOf, rectAt, snapTo } from '../src/ui/free-layout.ts';

const page = { width: 1400, height: 900 };
const search = { left: 420, top: 420, width: 560, height: 60 };
const widget = (left: number, top: number, width = 300, height = 100) => ({
  left,
  top,
  width,
  height,
});

test('a position keeps the widget inside a page of any size', () => {
  for (const rect of [widget(0, 0), widget(1100, 800), widget(37, 611)]) {
    const position = positionOf(rect, page);
    const same = rectAt(position, rect, page);
    assert.ok(Math.abs(same.left - rect.left) < 0.1 && Math.abs(same.top - rect.top) < 0.1);
    const small = rectAt(position, rect, { width: 800, height: 600 });
    assert.ok(small.left >= 0 && small.left + 300 <= 800);
    assert.ok(small.top >= 0 && small.top + 100 <= 600);
  }
  assert.deepEqual(positionOf(widget(1100, 800), page), { x: 1, y: 1 });
  assert.deepEqual(positionOf(widget(5000, -50), page), { x: 1, y: 0 });
  // A widget as wide as the page leaves no space to share.
  assert.deepEqual(positionOf(widget(0, 0, 1400, 100), page), { x: 0, y: 0 });
});

test('a widget never covers the search bar', () => {
  const place = (rect: ReturnType<typeof widget>) => {
    const { left, top } = keepClear(rect, page, search);
    return [left, top];
  };
  assert.deepEqual(place(widget(20, 400)), [20, 400], 'beside it is fine');
  assert.deepEqual(place(widget(500, 100)), [500, 100]);
  assert.deepEqual(place(widget(500, 350)), [500, 304], 'goes above');
  assert.deepEqual(place(widget(500, 440)), [500, 496], 'goes below');
  assert.deepEqual(place(widget(500, 300, 300, 450)), [104, 300], 'too tall, so beside it');
  assert.deepEqual(place(widget(-90, 2000)), [0, 800], 'inside the page');
  assert.deepEqual(place(widget(0, 0, 1400, 900)), [0, 0], 'fits nowhere');
});

test('a dragged widget snaps to lines close by, and only to those', () => {
  const others = [widget(100, 100)];
  const place = (rect: ReturnType<typeof widget>) => {
    const { rect: snapped, guides } = snapTo(rect, others, page, search);
    return [snapped.left, snapped.top, guides];
  };
  assert.deepEqual(place(widget(547, 600)), [550, 600, { x: 700 }], 'the middle of the page');
  assert.deepEqual(place(widget(800, 103)), [800, 100, { y: 100 }], 'the top of another widget');
  assert.deepEqual(place(widget(28, 873, 300, 0)), [24, 876, { x: 24, y: 876 }], 'the margins');
  assert.deepEqual(place(widget(1080, 640)), [1076, 640, { x: 1376 }], 'the right margin');
  assert.deepEqual(place(widget(985, 640)), [980, 640, { x: 980 }], 'the side of the search bar');
  assert.deepEqual(place(widget(812, 640)), [812, 640, {}], 'too far from every line');
});
