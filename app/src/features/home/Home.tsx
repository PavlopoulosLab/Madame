// The first page: the question MADAME answers, asked with the data that are open; the five steps; every other topic.
import type { Ctx } from '../../app/context';
import { STEPS } from '../../app/navigation';
import { Topics } from '../../app/StepPath';
import { CommunityPicture, ToolMark } from '../../ui';
import './home.css';

const READS = ['qiime2', 'dada2', 'biobakery', 'kraken2', 'bracken', 'mgnify', 'picrust2'];

export default function Home({ ctx }: { ctx: Ctx }) {
  const { proc, dsAll } = ctx;
  return (
    <div className="home">
      <section className="home-top">
        <div className="home-intro">
          <h1>What lives in your samples, and what changes?</h1>
          <div>
            <p>Bring the abundance table your pipeline made. MADAME walks you from checking it to a finished figure, test and methods text, for 16S, shotgun, viral and genome data. The analysis runs in your browser; your data leave it only if you share them or call an online service.</p>
            <div className="home-start">
              <button className="btn big tape-btn" onClick={() => ctx.goto('data')}>Analyse your data</button>
              <button className="btn big ghost" onClick={() => ctx.goto('data', 'real')}>Open a published study</button>
              <button className="btn big ghost" onClick={() => ctx.goto('data', 'tutorial')}>Try a tutorial</button>
            </div>
          </div>
        </div>
        {proc.samples.length > 0 && proc.taxa.length > 0 && <>
          <CommunityPicture proc={proc} groups={ctx.groups} levels={ctx.levels} onOpen={() => ctx.goto('composition')} />
          <p className="home-caption">{dsAll.name}. Each column is a sample, each colour a taxon, and the pale part all the others. <button className="link-btn" onClick={() => ctx.goto('composition')}>Open it in Composition</button></p>
        </>}
      </section>
      <section className="home-part">
        <h2>From table to report in five steps</h2>
        <ol className="home-steps">
          {STEPS.map((g) => <li key={g.id}><button onClick={() => ctx.goto(g.tabs[0].id)}><span className="path-n" aria-hidden>{g.step}</span><b>{g.label}</b><span>{g.blurb}</span></button></li>)}
        </ol>
      </section>
      <section className="home-part">
        <h2>When your study needs more</h2>
        <Topics goto={ctx.goto} />
      </section>
      <section className="home-part home-reads">
        <h2>Reads the tables of</h2>
        <p>{READS.map((t) => <ToolMark key={t} id={t} h={26} link />)}</p>
        <button className="link-btn" onClick={() => ctx.goto('help', 'format-table')}>All file formats, with examples</button>
      </section>
    </div>
  );
}
