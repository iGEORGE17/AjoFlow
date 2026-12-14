import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable, map } from "rxjs";

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta: null;
}

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<ApiSuccessResponse<unknown>> {
    return next.handle().pipe(
      map((data) => ({
        success: true as const,
        data,
        meta: typeof (data as { meta?: unknown })?.meta === "object"
          ? (data as { meta: null }).meta
          : null,
      })),
    );
  }
}
