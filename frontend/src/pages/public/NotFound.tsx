import { Page } from '../../layout/Page.tsx';
import { ButtonLink } from '../../ui/Button.tsx';

export const NotFound = ({ what = 'This page does not exist' }: { what?: string }) => (
  <Page title={what} narrow>
    <div className="stack">
      <p>The link may be old, or the address may have a typing mistake.</p>
      <p>
        <ButtonLink to="/">Go to the start</ButtonLink>
      </p>
    </div>
  </Page>
);
