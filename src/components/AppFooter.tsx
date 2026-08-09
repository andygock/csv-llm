import styles from "./AppFooter.module.css";

const GITHUB_URL = "https://github.com/andygock/csv-llm";

export function AppFooter() {
  return (
    <footer className={styles.root} aria-label="Application footer">
      <div className={styles.footerCopy}>
        <strong>Disclaimer</strong>
        <p className={styles.disclaimer}>
          Distributed under the MIT License. This application is provided
          &quot;as is&quot;, without warranty of any kind, express or implied,
          including but not limited to the warranties of merchantability,
          fitness for a particular purpose, and non-infringement. In no event
          shall the authors or copyright holders be liable for any claim,
          damages, or other liability, whether in an action of contract, tort,
          or otherwise, arising from, out of, or in connection with the software
          or the use or other dealings in the software.
        </p>
      </div>
      <a
        className={styles.footerLink}
        href={GITHUB_URL}
        target="_blank"
        rel="noreferrer"
        aria-label="Open the project's GitHub page"
      >
        View on GitHub
      </a>
    </footer>
  );
}
