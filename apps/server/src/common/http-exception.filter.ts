import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";

/**
 * Returns the Postgres SQLSTATE code behind an error, if any. Drizzle wraps
 * driver errors, so this follows the `cause` chain.
 */
function postgresErrorCode(error: unknown): string | undefined {
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = cause;
  }
  return undefined;
}

/**
 * Describes an unexpected error for the logs. Drizzle's query errors put the
 * bound parameters (emails, phone numbers, tokens) in their message and keep
 * the driver's reason only in `cause`, so this logs the SQL text and the
 * cause chain, never the parameters.
 */
function describeForLog(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const query = (error as { query?: unknown }).query;
  const lines =
    typeof query === "string"
      ? [
          `Failed query: ${query}`,
          // The stack repeats the message, parameters included: keep only frames.
          ...(error.stack?.split("\n").filter((line) => /^\s+at /.test(line)) ?? []),
        ]
      : [error.stack ?? error.message];
  for (let current = error.cause, depth = 0; current && depth < 5; depth++) {
    if (!(current instanceof Error)) {
      lines.push(`Caused by: ${String(current)}`);
      break;
    }
    const code = (current as { code?: unknown }).code;
    lines.push(`Caused by: ${typeof code === "string" ? `[${code}] ` : ""}${current.message}`);
    current = current.cause;
  }
  return lines.join("\n");
}

/**
 * Postgres "data exception" errors (SQLSTATE class 22: a malformed uuid,
 * an impossible date, a value too long) come from bad input that got past
 * validation. Report them as a 400 without exposing database details.
 */
function asClientError(exception: unknown): unknown {
  if (exception instanceof HttpException) return exception;
  if (postgresErrorCode(exception)?.startsWith("22")) {
    return new BadRequestException({
      code: "VALIDATION_ERROR",
      message: "A value in the request is not valid.",
    });
  }
  return exception;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("HttpExceptionFilter");

  catch(caught: unknown, host: ArgumentsHost): void {
    const exception = asClientError(caught);
    if (!(exception instanceof HttpException)) {
      // Unexpected errors would otherwise leave no trace in the logs.
      this.logger.error(describeForLog(caught));
    }
    const context = host.switchToHttp();
    const response = context.getResponse<{
      status(statusCode: number): {
        json(body: unknown): void;
      };
    }>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;
    const message =
      typeof exceptionResponse === "string"
        ? exceptionResponse
        : typeof exceptionResponse === "object" &&
            exceptionResponse !== null &&
            "message" in exceptionResponse
          ? String((exceptionResponse as { message: unknown }).message)
          : "An unexpected error occurred.";

    response.status(status).json({
      success: false,
      error: {
        code: this.getCode(exception, status),
        message,
      },
    });
  }

  private getCode(exception: unknown, status: number): string {
    if (exception instanceof HttpException) {
      const response = exception.getResponse();
      if (
        typeof response === "object" &&
        response !== null &&
        "code" in response &&
        typeof (response as { code: unknown }).code === "string"
      ) {
        return (response as { code: string }).code;
      }
    }

    if (status === HttpStatus.BAD_REQUEST) return "VALIDATION_ERROR";
    if (status === HttpStatus.UNAUTHORIZED) return "UNAUTHORIZED";
    if (status === HttpStatus.FORBIDDEN) return "FORBIDDEN";
    if (status === HttpStatus.NOT_FOUND) return "NOT_FOUND";
    return "INTERNAL_SERVER_ERROR";
  }
}
