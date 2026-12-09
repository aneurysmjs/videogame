import { DEFAULT_ORBIT, look, type Orbit, zoom } from '@/modules/game/lib/orbit';

/**
 * Mouse control of the orbit camera: hold the left button and drag to turn it, scroll to zoom.
 *
 * The cursor is never locked. Releasing the button ends the drag, and the mouse is free to leave
 * the game at any time. While a drag is in progress the pointer is *captured* to the game element,
 * so a drag that strays past its edge keeps turning the camera and still ends on release.
 */
export class MouseLook {
  orbit: Orbit = { ...DEFAULT_ORBIT };
  private dragPointer: number | null = null;

  constructor(private readonly target: HTMLElement) {
    target.addEventListener('pointerdown', this.onPointerDown);
    target.addEventListener('pointermove', this.onPointerMove);
    target.addEventListener('pointerup', this.endDrag);
    target.addEventListener('pointercancel', this.endDrag);
    target.addEventListener('lostpointercapture', this.endDrag);
    // Not passive: the wheel zooms the camera, so it must not also scroll the page.
    target.addEventListener('wheel', this.onWheel, { passive: false });
  }

  dispose() {
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    this.target.removeEventListener('pointermove', this.onPointerMove);
    this.target.removeEventListener('pointerup', this.endDrag);
    this.target.removeEventListener('pointercancel', this.endDrag);
    this.target.removeEventListener('lostpointercapture', this.endDrag);
    this.target.removeEventListener('wheel', this.onWheel);
    this.dragPointer = null;
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }

    // Clicking the game also gives it the keyboard.
    this.target.focus();
    this.dragPointer = event.pointerId;
    this.target.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.pointerId === this.dragPointer) {
      this.orbit = look(this.orbit, event.movementX, event.movementY);
    }
  };

  private readonly endDrag = (event: PointerEvent) => {
    if (event.pointerId !== this.dragPointer) {
      return;
    }

    this.dragPointer = null;

    if (this.target.hasPointerCapture(event.pointerId)) {
      this.target.releasePointerCapture(event.pointerId);
    }
  };

  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.orbit = zoom(this.orbit, event.deltaY);
  };
}
