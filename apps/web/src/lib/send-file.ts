export type SendProblem = 'tooLarge' | 'unavailable' | 'interrupted';

/** Sends a file straight to storage. fetch cannot tell how far it has got. */
export const sendFile = (url: string, type: string, file: Blob, onProgress?: (percent: number) => void) =>
  new Promise<SendProblem | undefined>((resolve) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('content-type', type);
    request.upload.onprogress = ({ loaded, total }) => onProgress?.(Math.floor((loaded / total) * 100));
    request.onload = () => resolve(request.status < 300 ? undefined : request.status === 413 ? 'tooLarge' : 'unavailable');
    request.onerror = () => resolve('interrupted');
    request.send(file);
  });
