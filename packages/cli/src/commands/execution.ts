import type { Command } from 'commander';
import { DeviceExecution, FULL_ACCESS_DEFAULT_PROFILE, TailscaleControl } from '@marifold/core';
import { createRuntime, loadConfig } from './RuntimeFactory';
import type { ConsolePrinter } from '../output/ConsolePrinter';

export function registerExecutionCommand(program: Command, printer: ConsolePrinter): void {
  const group = program.command('execution').description('Configure this device’s local execution capability and inspect durable jobs.');
  const device = () => new DeviceExecution(loadConfig(program).configPath);
  const action = <Args extends unknown[]>(fn: (...args: Args) => unknown) => (...args: Args) => {
    try { process.stdout.write(`${JSON.stringify(fn(...args), null, 2)}\n`); }
    catch (error) { printer.printError(error); process.exitCode = 1; }
  };
  group.command('mode [mode]').description('Show each profile’s mode, or set scoped/full for one profile with --profile. The default profile is full unless set otherwise. Full commands still require approval; no administrator permissions are granted.')
    .option('--profile <name>', 'Profile to set; required when setting a mode, so no command changes every profile at once')
    .action(action((mode: string | undefined, options: { profile?: string }) => {
      const execution = device();
      const profiles = createRuntime(program).listProfiles().map(profile => profile.name);
      if (mode !== undefined) {
        if (mode !== 'scoped' && mode !== 'full') { throw new Error('Expected scoped or full.'); }
        if (options.profile === undefined) { throw new Error(`Name the profile: marifold execution mode ${mode} --profile <name>. Modes are set one profile at a time.`); }
        if (!profiles.includes(options.profile)) { throw new Error(`Unknown profile '${options.profile}'. Profiles: ${profiles.join(', ')}.`); }
        execution.setMode(options.profile, mode);
      } else if (options.profile !== undefined && !profiles.includes(options.profile)) {
        throw new Error(`Unknown profile '${options.profile}'. Profiles: ${profiles.join(', ')}.`);
      }
      const shown = options.profile === undefined ? profiles : [options.profile];
      return { profiles: Object.fromEntries(shown.map(name => [name, execution.mode(name)])),
        note: `Applies only to this config on this device. Profile '${FULL_ACCESS_DEFAULT_PROFILE}' is full unless set otherwise; others are scoped. Work delegated here from a workspace host is always scoped. Already-started full-access jobs continue when a profile is turned off.` };
    }));
  group.command('jobs [id]').description('List recent jobs or retrieve a durable result by ID. Never reruns commands.')
    .action(action((id?: string) => id ? device().status(id) : device().recent()));
  group.command('tailscale <action>').description('check or restart the standalone macOS Tailscale app using existing OS permissions. For durable remote execution, invoke through shell_exec access=full.')
    .action(async (action: string) => {
      try {
        const tailscale = new TailscaleControl();
        if (action !== 'check' && action !== 'restart') { throw new Error('Expected check or restart.'); }
        const result = action === 'check' ? await tailscale.check() : await tailscale.restart();
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        if ('canRestart' in result ? !result.canRestart : !result.restarted || !result.vpnReady) { process.exitCode = 1; }
      } catch (error) { printer.printError(error); process.exitCode = 1; }
    });
}
