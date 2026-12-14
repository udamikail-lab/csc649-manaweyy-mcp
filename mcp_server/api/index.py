from main import server

app = server.streamable_http_app(
    streamable_http_path='/mcp',
    json_response=True,
    stateless_http=True,
    host='0.0.0.0',
)
