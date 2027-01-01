// About: what MADAME is, when it was last updated and how to cite it.
import { useState } from 'react';
import './about.css';

const ADDRESS = 'https://madame.pavlopouloslab.info/';
const REPOSITORY = 'https://github.com/PavlopoulosLab/Madame';
/** Change the status here when the paper is accepted, and add the authors, the year, the volume and the DOI. */
const PAPER = {
  authors: 'Pavlopoulos lab',
  title: 'MADAME: a browser-native platform for integrated and reproducible microbiome analysis',
  status: 'Submitted for publication',
};
const CITATION = `${PAPER.authors}. ${PAPER.title}. ${PAPER.status}. Version ${__APP_VERSION__}. ${ADDRESS}`;

/** the commit of this build; '' when the build did not know it */
const commit = __REVISION__ === 'unknown' ? '' : __REVISION__.replace('-modified', '');
const at = new Date(__UPDATED__);
const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export default function About() {
  const [copied, setCopied] = useState('');
  const copy = () => { (navigator.clipboard?.writeText(CITATION) ?? Promise.reject()).then(() => setCopied('Copied'), () => setCopied('Select the text to copy it')); };
  return (
    <div className="about-page">
      <p className="about-lead"><b>M</b>icrobiome <b>A</b>nalysis, <b>D</b>ata integration, <b>A</b>nnotation, <b>M</b>eta-analysis and <b>E</b>xploration</p>
      <p>MADAME turns the tables of 16S, shotgun, viral and genome pipelines into figures, statistics and a methods text. It is free, and there is nothing to install and no account to create.</p>
      <dl>
        <dt>Last update</dt>
        <dd><time dateTime={__UPDATED__}>{day}, {time} UTC</time></dd>
        <dt>Version</dt>
        <dd>{__APP_VERSION__}{commit && <>, commit {/-modified$/.test(__REVISION__) ? <>{commit} with local changes</> : <a href={`${REPOSITORY}/commit/${commit}`} target="_blank" rel="noreferrer">{commit.slice(0, 7)}</a>}</>}</dd>
        <dt>How to cite</dt>
        <dd>
          <p>{PAPER.authors}. <cite>{PAPER.title}</cite>. <b>{PAPER.status}</b>. <a href={ADDRESS}>{ADDRESS}</a></p>
          <button type="button" className="btn small" onClick={copy}>Copy the citation</button> <span className="small muted" role="status">{copied}</span>
        </dd>
        <dt>Web address</dt>
        <dd><a href={ADDRESS}>{ADDRESS}</a></dd>
        <dt>Source code</dt>
        <dd><a href={REPOSITORY} target="_blank" rel="noreferrer">{REPOSITORY.replace('https://', '')}</a></dd>
        <dt>Made by</dt>
        <dd><a href="https://github.com/PavlopoulosLab" target="_blank" rel="noreferrer">Pavlopoulos lab</a></dd>
        <dt>Questions and problems</dt>
        <dd><a href={`${REPOSITORY}/issues`} target="_blank" rel="noreferrer">Report them on GitHub</a></dd>
      </dl>
    </div>
  );
}
