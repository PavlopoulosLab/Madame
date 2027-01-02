// The first page: three questions, answered with the data that are open; the five steps; every other topic.
import type { ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { STEPS } from '../../app/navigation';
import { Topics } from '../../app/StepPath';
import { ToolMark } from '../../ui';
import { Crowd } from './Crowd';
import './home.css';

const READS = ['qiime2', 'dada2', 'biobakery', 'kraken2', 'bracken', 'mgnify', 'picrust2'];

export default function Home({ ctx, recovery }: { ctx: Ctx; /** the last analysis that this browser holds, if the user keeps copies */ recovery: ReactNode }) {
  const { proc } = ctx;
  return (
    <div className="home">
      <section className="home-top">
        <h1>Ask your microbes.</h1>
        <div className="home-intro">
          <p>MADAME turns your 16S, shotgun, viral or genome table into figures, statistics and a methods text. No code, no login. The analysis runs in your browser; your data leave it only if you share them or call an online service.</p>
          <div className="home-start">
            <button className="btn big tape-btn" onClick={() => ctx.goto('data')}>Analyse your data</button>
            <button className="btn big ghost" onClick={() => ctx.goto('data', 'real')}>Explore published studies</button>
            <button className="btn big ghost" onClick={() => ctx.goto('data', 'tutorial')}>Try an example</button>
            <button className="link-btn" onClick={() => ctx.goto('public')}>Search repositories</button>
          </div>
        </div>
        {recovery}
      </section>
      {proc.samples.length > 0 && proc.taxa.length > 0 && <Crowd ctx={ctx} />}
      <section className="home-part">
        <h2>From table to report in five steps</h2>
        <ol className="home-steps">
          {STEPS.map((g) => <li key={g.id}><button onClick={() => ctx.goto(g.tabs[0].id)}><span className="path-n" aria-hidden>{g.step}</span><b>{g.label}</b><span>{g.blurb}</span></button></li>)}
        </ol>
      </section>
      <section className="home-part">
        <h2>Advanced analyses</h2>
        <Topics goto={ctx.goto} need={ctx.need} brief />
      </section>
      <section className="home-part home-reads">
        <h2>Reads the tables of</h2>
        <p>{READS.map((t) => <ToolMark key={t} id={t} h={26} link />)}</p>
        <button className="link-btn" onClick={() => ctx.goto('help', 'format-table')}>All file formats</button>
      </section>
    </div>
  );
}
