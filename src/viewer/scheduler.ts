// One render at a time, newest first. Scrolling quickly queues many pages;
// the ones still on screen are the ones asked for last.

type Job = { key: string; run: () => Promise<void> };

const queue: Job[] = [];
let busy = false;

async function pump() {
  if (busy) return;
  const job = queue.pop();
  if (!job) return;
  busy = true;
  try {
    await job.run();
  } finally {
    busy = false;
    void pump();
  }
}

export function schedule(key: string, run: () => Promise<void>): () => void {
  cancel(key);
  const job = { key, run };
  queue.push(job);
  void pump();
  return () => {
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
  };
}

function cancel(key: string) {
  const i = queue.findIndex((j) => j.key === key);
  if (i >= 0) queue.splice(i, 1);
}
