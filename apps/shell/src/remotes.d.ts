declare module 'portfolio/Portfolio' {
  import type { ComponentType } from 'react';
  import type { PortfolioProps } from '@walletguard/contracts';
  const Portfolio: ComponentType<PortfolioProps>;
  export default Portfolio;
}
