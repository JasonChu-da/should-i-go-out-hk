"use client";

export default function ErrorBoundary({ reset }: { reset: () => void }) {
  return <main className="crossing">
    <section className="failure" role="alert">
      <h1>信號中斷</h1>
      <button onClick={reset}>重試</button>
      <a href="https://www.hko.gov.hk/tc/index.html">香港天文台 ↗</a>
    </section>
  </main>;
}
