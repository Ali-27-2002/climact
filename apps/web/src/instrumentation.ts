import type { Instrumentation } from 'next';
import { describeError, log, organizationIn, requestIdIn } from './lib/log';

// Every error the server did not expect, from pages, actions, routes and the proxy.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  log('request_error', {
    requestId: requestIdIn(request.headers),
    organization: organizationIn(request.path),
    method: request.method,
    route: context.routePath,
    kind: context.routeType,
    ...describeError(error),
  });
};
