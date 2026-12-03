import net from 'node:net';

export interface PrinterDispatchResult {
  status: 'completed' | 'failed';
  errorMessage?: string;
}

export function isUnsafePrinterHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  if (process.env.ALLOW_LOCAL_PRINTER_TEST === 'true') {
    return false;
  }
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower.startsWith('169.254.')
  );
}

export async function dispatchTcp9100Job(
  host: string,
  port: number,
  zplPayload: string,
  timeoutMs = 3000,
): Promise<PrinterDispatchResult> {
  if (!host.trim()) {
    return { status: 'failed', errorMessage: 'Printer host/IP is required for TCP/9100.' };
  }
  if (isUnsafePrinterHost(host)) {
    return { status: 'failed', errorMessage: `Blocked unsafe printer host '${host}'.` };
  }

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (res: PrinterDispatchResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(timeoutMs);

    socket.on('connect', () => {
      socket.write(zplPayload, 'utf8', (err) => {
        if (err) {
          finish({ status: 'failed', errorMessage: err.message });
        } else {
          socket.end(() => finish({ status: 'completed' }));
        }
      });
    });

    socket.on('timeout', () => {
      finish({ status: 'failed', errorMessage: `Printer connection timed out after ${timeoutMs}ms.` });
    });

    socket.on('error', (err) => {
      finish({ status: 'failed', errorMessage: err.message });
    });
  });
}
