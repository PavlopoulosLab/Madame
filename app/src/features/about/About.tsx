// About: what MADAME is, the date of the last update and the publication.
import './about.css';

/** Change the status here when the paper is accepted, and add the authors, the year and the DOI. */
const PAPER = {
  title: 'MADAME: browser-based, validated analysis and integration of microbiome profiles',
  journal: 'Nucleic Acids Research',
  status: 'Submitted to the Web Server issue',
};
const REPOSITORY = 'https://github.com/PavlopoulosLab/Madame';
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function About() {
  return (
    <div className="about-page">
      <p className="about-lead"><b>M</b>icrobiome <b>A</b>nalysis, <b>D</b>ata integration, <b>A</b>nnotation, <b>M</b>eta-analysis and <b>E</b>xploration</p>
      <p>MADAME turns the tables of 16S, shotgun, viral and genome pipelines into figures, statistics and a methods text. It is free, and there is nothing to install and no account to create.</p>
      <dl>
        <dt>Publication</dt>
        <dd><cite>{PAPER.title}</cite><span>{PAPER.status} of <i>{PAPER.journal}</i>.</span></dd>
        <dt>Last update</dt>
        <dd><time dateTime={__UPDATED__}>{date(__UPDATED__)}</time></dd>
        <dt>Made by</dt>
        <dd><a href="https://github.com/PavlopoulosLab" target="_blank" rel="noreferrer">Pavlopoulos lab</a></dd>
        <dt>Source code</dt>
        <dd><a href={REPOSITORY} target="_blank" rel="noreferrer">PavlopoulosLab/Madame on GitHub</a></dd>
        <dt>Questions and problems</dt>
        <dd><a href={`${REPOSITORY}/issues`} target="_blank" rel="noreferrer">Report them on GitHub</a></dd>
      </dl>
    </div>
  );
}
