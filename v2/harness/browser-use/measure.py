# SPDX-License-Identifier: MIT
"""Run browser-use's native 1.x agent against the shared model gateway."""
import asyncio
import json
import os
import sys
import time
from pathlib import Path

os.environ['ANONYMIZED_TELEMETRY'] = 'false'
os.environ['BROWSER_USE_LOGGING_LEVEL'] = 'error'

from browser_use import Agent, Browser, ChatOpenAI


async def browser_observer(request, request_path, endpoint, work):
    output = work / 'browser-observation.json'
    ready = work / 'browser-observer-ready'
    process = await asyncio.create_subprocess_exec(
        request['nodeExecutable'], str(Path(request['root']) / 'harness/public-sites/observe-cdp.mjs'),
        endpoint, request_path, str(output), str(ready),
    )
    deadline = time.monotonic() + 20
    try:
        while not ready.exists():
            if process.returncode is not None or time.monotonic() > deadline:
                raise RuntimeError('Passive browser observer unavailable')
            await asyncio.sleep(0.05)
    except BaseException:
        await stop_observer(process)
        raise
    return process, output


async def stop_observer(process):
    if process.returncode is None:
        process.terminate()
    try:
        await asyncio.wait_for(process.wait(), timeout=10)
    except asyncio.TimeoutError:
        process.kill()
        await process.wait()


async def measure(request, request_path):
    config, task = request['config'], request['task']
    work = Path(request['work'])
    workspace = work / 'workspace'
    work_downloads = work / 'observed-downloads'
    for path in [workspace, work_downloads, work / 'home']:
        path.mkdir(exist_ok=True)
    os.environ['HOME'] = str(work / 'home')
    port_file = work / 'profile' / 'DevToolsActivePort'
    browser = Browser('chromium', executable_path=request['installation']['chromium'], headless=True,
                      user_data_dir=port_file.parent, keep_alive=True, live_view=False)
    llm = ChatOpenAI(model=config['model'], base_url=request['gateway']['baseUrl'],
                     api_key=os.environ['BENCH_GATEWAY_KEY'], temperature=config['temperature'])
    instructions = 'Use the browser to navigate and interact with websites. Local files may be used for browser uploads and downloads, and for reading documents discovered in the browser.'
    if attachment := task.get('attach'):
        (workspace / attachment['filename']).write_text(attachment['text'])
        instructions += f" The user attachment {attachment['filename']} is in the workspace."
    agent = Agent(task['ask'], llm=llm, browser=browser, workspace=workspace, judge=False,
                  use_vision=False, extend_system_message=instructions)
    observer = observation_path = result = failure = None
    started = ended = None
    launch_start = time.monotonic()
    timed_out = False
    try:
        await asyncio.wait_for(browser.start(), timeout=90)
        if task.get('suite') or task['id'] in ('B', 'J', 'L'):
            port = int(port_file.read_text().splitlines()[0])
            observer, observation_path = await browser_observer(request, request_path, f'http://127.0.0.1:{port}', work)
        started = time.monotonic()
        result = await asyncio.wait_for(agent.run(max_steps=config['maxSteps'], timeout=config['maxSeconds']),
                                        timeout=config['maxSeconds'] + 1)
        ended = time.time() * 1000
        timed_out = result.status == 'timeout'
    except asyncio.TimeoutError:
        timed_out = True
    except Exception as error:
        failure = f'{type(error).__name__}: {str(error)[:400]}'
    finally:
        try:
            if observer:
                await stop_observer(observer)
        finally:
            try:
                await asyncio.wait_for(agent.close(), timeout=15)
            finally:
                await asyncio.wait_for(browser.stop(), timeout=15)
    evidence = json.loads(observation_path.read_text()) if observation_path and observation_path.exists() else {}
    if ended and (public := evidence.get('public_site')):
        public['cutoff_ms'] = ended
        public['events'] = [row for row in public.get('events', []) if row.get('captured_at_ms', 0) <= ended]
    usage = result.usage if result is not None and result.usage.get('requests') else None
    steps = result.number_of_steps() if result is not None else None
    return {
        'answer': (result.final_result() or '') if result is not None else '',
        'timed_out': timed_out,
        'error': failure or (None if result is not None and result.is_done() else
                             (result.error if result is not None else None) or 'agent did not finish'),
        'seconds': result.total_duration_seconds() if result is not None and started is not None else None,
        'launch_seconds': started - launch_start if started is not None else None,
        'steps': steps,
        'rounds': steps,
        'tokens': None if not usage else {'input': usage.get('input'), 'cached': usage.get('cache_read'), 'output': usage.get('output')},
        'approvals': 0,
        'actions': [],
        'evidence': {**evidence, 'native_status': result.status if result is not None else None,
                     'native_model_requests': usage.get('requests') if usage else None},
    }


async def main():
    request_path = Path(sys.argv[1])
    try:
        result = await measure(json.loads(request_path.read_text()), str(request_path))
    except Exception as error:
        result = {'answer': '', 'seconds': None, 'rounds': None, 'tokens': None, 'timed_out': False,
                  'error': f'{type(error).__name__}: {str(error)[:400]}'}
    Path(sys.argv[2]).write_text(json.dumps(result))


if __name__ == '__main__':
    asyncio.run(main())
