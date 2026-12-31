// Beside a title: the method works, but its results need particular care
import { Hint } from './Hint';

export const Experimental = ({ children }: { children: string }) => <span className="experimental">Experimental <Hint label="Why experimental">{children}</Hint></span>;
