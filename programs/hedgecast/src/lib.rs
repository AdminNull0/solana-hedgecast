use anchor_lang::prelude::*;

declare_id!("HdgCst1111111111111111111111111111111111111");

/// HedgeCast Atomic Paradigm pm-AMM Prediction Market + Correlated Perp Delta-Hedge Program
#[program]
pub mod hedgecast {
    use super::*;

    pub fn initialize_market(
        ctx: Context<InitializeMarket>,
        market_id: [u8; 32],
        initial_prob_bps: u16,
        liquidity_l: u64,
        perp_beta_bps: i16,
    ) -> Result<()> {
        require!(initial_prob_bps > 100 && initial_prob_bps < 9900, HedgeCastError::InvalidProbability);
        require!(liquidity_l > 0, HedgeCastError::InvalidLiquidity);

        let market = &mut ctx.accounts.market;
        market.authority = ctx.accounts.authority.key();
        market.market_id = market_id;
        market.prob_yes_bps = initial_prob_bps;
        market.liquidity_l = liquidity_l;
        market.perp_beta_bps = perp_beta_bps;
        market.total_yes_shares = 0;
        market.total_no_shares = 0;
        market.net_perp_hedge_usd = 0;
        market.bump = ctx.bumps.market;
        Ok(())
    }

    /// Executes binary pm-AMM fill and records atomic correlated perpetual delta-hedge
    /// commitment inside a single Solana transaction slot.
    pub fn atomic_trade_and_hedge(
        ctx: Context<AtomicTradeAndHedge>,
        buy_yes: bool,
        stake_micro_usd: u64,
        perp_delta_notional_micro_usd: i64,
        commitment_digest: [u8; 32],
    ) -> Result<()> {
        require!(stake_micro_usd > 0, HedgeCastError::InvalidStake);

        let market = &mut ctx.accounts.market;
        let spot_bps = if buy_yes {
            market.prob_yes_bps as u64
        } else {
            10_000u64.saturating_sub(market.prob_yes_bps as u64)
        };
        let shares_out = stake_micro_usd
            .checked_mul(10_000)
            .and_then(|v| v.checked_div(spot_bps.max(100)))
            .ok_or(HedgeCastError::MathOverflow)?;

        if buy_yes {
            market.total_yes_shares = market
                .total_yes_shares
                .checked_add(shares_out)
                .ok_or(HedgeCastError::MathOverflow)?;
            let shift = (stake_micro_usd / market.liquidity_l.max(1)).min(400) as u16;
            market.prob_yes_bps = market.prob_yes_bps.saturating_add(shift).min(9900);
        } else {
            market.total_no_shares = market
                .total_no_shares
                .checked_add(shares_out)
                .ok_or(HedgeCastError::MathOverflow)?;
            let shift = (stake_micro_usd / market.liquidity_l.max(1)).min(400) as u16;
            market.prob_yes_bps = market.prob_yes_bps.saturating_sub(shift).max(100);
        }

        market.net_perp_hedge_usd = market
            .net_perp_hedge_usd
            .checked_add(perp_delta_notional_micro_usd)
            .ok_or(HedgeCastError::MathOverflow)?;

        emit!(AtomicHedgeExecuted {
            trader: ctx.accounts.trader.key(),
            market: market.key(),
            buy_yes,
            stake_micro_usd,
            shares_out,
            new_prob_yes_bps: market.prob_yes_bps,
            perp_delta_notional_micro_usd,
            commitment_digest,
        });
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(market_id: [u8; 32])]
pub struct InitializeMarket<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + MarketState::INIT_SPACE,
        seeds = [b"market", market_id.as_ref()],
        bump
    )]
    pub market: Account<'info, MarketState>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AtomicTradeAndHedge<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(mut)]
    pub market: Account<'info, MarketState>,
}

#[account]
#[derive(InitSpace)]
pub struct MarketState {
    pub authority: Pubkey,
    pub market_id: [u8; 32],
    pub prob_yes_bps: u16,
    pub liquidity_l: u64,
    pub perp_beta_bps: i16,
    pub total_yes_shares: u64,
    pub total_no_shares: u64,
    pub net_perp_hedge_usd: i64,
    pub bump: u8,
}

#[event]
pub struct AtomicHedgeExecuted {
    pub trader: Pubkey,
    pub market: Pubkey,
    pub buy_yes: bool,
    pub stake_micro_usd: u64,
    pub shares_out: u64,
    pub new_prob_yes_bps: u16,
    pub perp_delta_notional_micro_usd: i64,
    pub commitment_digest: [u8; 32],
}

#[error_code]
pub enum HedgeCastError {
    #[msg("Initial probability must be strictly within 1%..99%")]
    InvalidProbability,
    #[msg("Liquidity parameter L must be positive")]
    InvalidLiquidity,
    #[msg("Stake amount must be positive")]
    InvalidStake,
    #[msg("Fixed-point math overflow")]
    MathOverflow,
}
