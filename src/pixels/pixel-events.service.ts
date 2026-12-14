import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export interface PlacedPixelEvent {
  x: number;
  y: number;
  color: number;
  userId: string;
  username: string;
  placedAt: Date;
  cooldownMs: number;
}

@Injectable()
export class PixelEventsService {
  private readonly subject = new Subject<PlacedPixelEvent>();

  readonly placed$ = this.subject.asObservable();

  emit(event: PlacedPixelEvent): void {
    this.subject.next(event);
  }
}
