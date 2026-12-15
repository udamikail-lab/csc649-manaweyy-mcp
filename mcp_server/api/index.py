from main import server

_mcp_app = server.streamable_http_app(
    streamable_http_path='/mcp',
    json_response=True,
    stateless_http=True,
    host='0.0.0.0',
)


async def app(scope, receive, send):
    """Restore the MCP path when Vercel rewrites requests to the function path."""
    if scope['type'] == 'http' and scope.get('path') in ('/api/index', '/api/index.py', '/python'):
        scope = dict(scope, path='/mcp', raw_path=b'/mcp')
    await _mcp_app(scope, receive, send)
