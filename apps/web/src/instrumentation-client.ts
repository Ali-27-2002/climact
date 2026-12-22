import { reportProblem } from './lib/report';

window.addEventListener('error', (event) => reportProblem(event.error));
window.addEventListener('unhandledrejection', (event) => reportProblem(event.reason));
